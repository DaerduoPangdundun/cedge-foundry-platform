import {record} from '../../domain/value';
import {compareFail,compareFrame,compareResponse,sealedSha,type PdfCompareFrame,type PdfCompareSide} from './pdfComparison';

export type PdfHybridBounds=[number,number,number,number];
export type PdfHybridStatus='native_text'|'mixed_native_raster'|'raster_review'|'unmapped_text_review'|'text_geometry_review'|'vector_review'|'no_text_evidence';
export type PdfHybridRegion={id:string;column:number;row:number;bounds:PdfHybridBounds;status:PdfHybridStatus;nativeTextRecords:number;readableGlyphs:number;unmappedGlyphs:number;uncertainTextRecords:number;imageRecords:number;uncertainImageRecords:number;vectorRecords:number};
export type PdfHybridRegionEvidence={resultId:string;sha256:string;sourceKey:string;frame:PdfCompareFrame;indexResultId:string;indexResultSha256:string;indexManifestSha256:string;bounds:PdfHybridBounds;columns:number;rows:number;cells:PdfHybridRegion[];indexComplete:boolean;scannedRecords:number;totalRecordCount:number;skippedChunks:number;decodedBytes:number;paintVisibility:'unverified';textImageClipAssociation:'unavailable'};
export type PdfPageCoverage={frame:PdfCompareFrame;available:boolean;text:{sampled:number|null;total:number|null;truncated:boolean|null};vectors:{sampledPaths:number|null;totalPaths:number|null;sampledItems:number|null;sourceItemsInSampledPaths:number|null;truncated:boolean|null};imagePlacements:number|null;semanticCoverage:'unavailable'|'unknown'};
export type PdfHybridQueryRow={id:string;kind:'text'|'vector'|'image'|'clip'|'context';ordinal:number;bounds:PdfHybridBounds;layer:string;text?:string;shape?:string;imageTransform?:number[];pixelWidth?:number;pixelHeight?:number};
export type PdfHybridQueryPage={resultId:string;sha256:string;sourceKey:string;regionId:string;rows:PdfHybridQueryRow[];nextCursor:string|null;terminal:boolean;indexComplete:boolean;totalRecordCount:number;request:PdfHybridQueryRequest};
export type PdfHybridQueryRequest={operation:'query';fileId:string;expectedSourceSha256:string;pageNumber:number;indexResultId:string;indexResultSha256:string;rotation:0;bounds:PdfHybridBounds;limit:128;cursor?:string};
export type PdfHybridAnalyzeRequest={operation:'analyze';fileId:string;expectedSourceSha256:string;pageNumber:number;indexResultId:string;indexResultSha256:string;expectedPageFingerprint:string;rotation:0;bounds:PdfHybridBounds;gridColumns:4;gridRows:4};
/** Internal expectation from the independently opened index; it is never an analyze DTO or permission. */
export type PdfHybridStoredExpectation={schema:'drawing-document-index.v1'|'drawing-document-index.v2';projectId:string;parserProfile:string;recordCount:number;complete:boolean};
export class PdfHybridCapacityError extends Error {constructor(){super('The bounded regional analysis needs a smaller area.');}}
/** The SDK validates version 1 on the wire, then exposes code/phase/status on Error. */
export function pdfHybridSdkCapacityFailure(value:unknown):PdfHybridCapacityError|null{
 const failure=record(value);
 return failure.code==='REQUEST_INVALID'&&failure.phase==='tool'&&failure.status===413?new PdfHybridCapacityError():null;
}

const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value);
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1_000_000;
const id=(value:unknown):value is string=>typeof value==='string'&&!!value.trim()&&value.length<=200;
const count=(value:unknown,max=Number.MAX_SAFE_INTEGER):number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=max?value:compareFail();
const flag=(value:unknown):boolean=>typeof value==='boolean'?value:compareFail();
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function frame(value:unknown):PdfCompareFrame{
 const parsed=compareFrame(value);if(typeof parsed.rotation!=='number'||parsed.cropBox.some(n=>!finite(n))||parsed.cropBox[0]>=parsed.cropBox[2]||parsed.cropBox[1]>=parsed.cropBox[3])return compareFail();
 return {coordinateSystem:parsed.coordinateSystem,pageNumber:parsed.pageNumber,width:parsed.width,height:parsed.height,rotation:parsed.rotation,cropBox:[...parsed.cropBox],pageFingerprint:parsed.pageFingerprint};
}
const sameFrame=(a:unknown,b:unknown)=>equal(frame(a),frame(b));
function bounds(value:unknown,positive=false):PdfHybridBounds{
 if(!Array.isArray(value)||value.length!==4||!value.every(finite)||value[0]>value[2]||value[1]>value[3]||positive&&(value[0]===value[2]||value[1]===value[3]))return compareFail();
 return [...value] as PdfHybridBounds;
}
const intersects=(a:number[],b:number[])=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const bounded=(value:unknown,max:number)=>{if(new TextEncoder().encode(JSON.stringify(value)).length>max)return compareFail();};
function pageFrame(page:Record<string,unknown>,wanted:PdfCompareFrame){
 if(!sameFrame(page.coordinateFrame,wanted)||['pageNumber','pageFingerprint','coordinateSystem','width','height','rotation'].some(key=>page[key]!==undefined&&page[key]!==record(wanted)[key])||page.cropBox!==undefined&&!equal(page.cropBox,wanted.cropBox))return compareFail();
}

/** Bind the source and index separately; the manifest SHA never enters a tool DTO. */
export function pdfHybridSideKey(side:PdfCompareSide):string{
 const f=frame(side.frame),index=side.index,manifest=record(side).indexManifestSha256;
 if(!id(side.file.resourceId)||!id(side.file.fileId)||!sealedSha(side.file.sha256)||side.number!==f.pageNumber||!index||index.sourceResourceId!==side.file.resourceId||index.fileId!==side.file.fileId||index.expectedSourceSha256!==side.file.sha256||index.pageNumber!==side.number||!uuid(index.indexResultId)||!sealedSha(index.indexResultSha256)||!sealedSha(manifest))return compareFail();
 return JSON.stringify([side.file.resourceId,side.file.fileId,side.file.sha256,side.number,f,index.indexResultId,index.indexResultSha256,manifest]);
}

export function readPdfHybridRegionEvidence(value:unknown,side:PdfCompareSide):PdfHybridRegionEvidence{
 const sourceKey=pdfHybridSideKey(side),response=compareResponse(value,'analyze',side.file),r=response.result,h=record(r.hybrid),coverage=record(h.coverage),grid=record(h.grid),f=frame(side.frame);
 bounded(r,96*1024);
 if(!uuid(response.resultId)||r.requiresHumanReview!==true||!Array.isArray(r.artifacts)||r.artifacts.length||h.schemaVersion!=='drawing-document-hybrid-analysis.v1'||h.indexResultId!==side.index!.indexResultId||h.indexManifestSha256!==record(side).indexManifestSha256||h.canonicalPageFingerprint!==f.pageFingerprint||!sameFrame(h.canonicalCoordinateFrame,f)||!sameFrame(h.coordinateFrame,f)||h.mayExecuteOcr!==false||h.mayExecuteVlm!==false||h.quantityEligible!==false||h.requiresHumanReview!==true)return compareFail();
 pageFrame(record(r.page),f);
 const columns=count(grid.columns,8),rows=count(grid.rows,8),area=bounds(h.bounds,true);
 if(!columns||!rows||!Array.isArray(h.cells)||h.cells.length!==columns*rows||area[0]<0||area[1]<0||area[2]>f.width||area[3]>f.height||coverage.scanComplete!==true||coverage.semanticCoverage!=='unavailable'||coverage.textGeometry!=='native_glyph_bounds'||coverage.imageGeometry!=='affine_footprint'||coverage.paintVisibility!=='unverified'||coverage.textImageClipAssociation!=='unavailable')return compareFail();
 const indexComplete=flag(coverage.indexComplete),scannedRecords=count(coverage.scannedRecords,1_000_000),totalRecordCount=count(coverage.totalRecordCount,1_000_000),skippedChunks=count(coverage.skippedChunks,1_000_000),decodedBytes=count(coverage.decodedBytes,256*1024*1024);
 if(scannedRecords>totalRecordCount)return compareFail();
 const cellWidth=(area[2]-area[0])/columns,cellHeight=(area[3]-area[1])/rows;
 const cells:PdfHybridRegion[]=h.cells.map((value,i)=>{
  const cell=record(value),column=i%columns,row=Math.floor(i/columns),cellBounds=bounds(cell.bounds,true),expected=[area[0]+column*cellWidth,area[1]+row*cellHeight,column===columns-1?area[2]:area[0]+(column+1)*cellWidth,row===rows-1?area[3]:area[1]+(row+1)*cellHeight];
  if(cell.id!==`region-${column+1}-${row+1}`||!equal(cellBounds,expected))return compareFail();
  const nativeTextRecords=count(cell.nativeTextRecords,scannedRecords),readableGlyphs=count(cell.readableGlyphs,2_000_000),unmappedGlyphs=count(cell.unmappedGlyphs,2_000_000),uncertainTextRecords=count(cell.uncertainTextRecords,nativeTextRecords),imageRecords=count(cell.imageRecords,scannedRecords),uncertainImageRecords=count(cell.uncertainImageRecords,scannedRecords),vectorRecords=count(cell.vectorRecords,scannedRecords);
  if(nativeTextRecords+imageRecords+uncertainImageRecords+vectorRecords>scannedRecords||!nativeTextRecords&&(readableGlyphs||unmappedGlyphs))return compareFail();
  const [status,action]:[PdfHybridStatus,string]=unmappedGlyphs?['unmapped_text_review','review_native_mapping']:uncertainTextRecords||uncertainImageRecords?['text_geometry_review','review_text_geometry']:readableGlyphs&&imageRecords?['mixed_native_raster','select_smaller_roi']:readableGlyphs?['native_text','use_native_text']:imageRecords?['raster_review','review_raster_region']:vectorRecords?['vector_review','attest_visible_outlined_text']:['no_text_evidence','no_text_evidence'];
  if(cell.status!==status||cell.nextAction!==action||!Array.isArray(cell.examples)||cell.examples.length>6)return compareFail();
  const seen=new Set<string>(),ordinals=new Set<number>(),examples={text:0,image:0,vector:0};
  for(const value of cell.examples){const example=record(value),kind=example.kind as keyof typeof examples,ordinal=count(example.ordinal,totalRecordCount-1);
   if(!['text','image','vector'].includes(kind)||typeof example.id!=='string'||!new RegExp(`^pdf-${kind}:[a-f0-9]{64}$`,'u').test(example.id)||seen.has(example.id)||ordinals.has(ordinal)||++examples[kind]>2||!(kind==='text'?nativeTextRecords:kind==='image'?imageRecords+uncertainImageRecords:vectorRecords))return compareFail();seen.add(example.id);ordinals.add(ordinal);
  }
  return {id:cell.id as string,column:column+1,row:row+1,bounds:cellBounds,status,nativeTextRecords,readableGlyphs,unmappedGlyphs,uncertainTextRecords,imageRecords,uncertainImageRecords,vectorRecords};
 });
 return {resultId:response.resultId,sha256:response.sha256,sourceKey,frame:f,indexResultId:side.index!.indexResultId,indexResultSha256:side.index!.indexResultSha256,indexManifestSha256:String(h.indexManifestSha256),bounds:area,columns,rows,cells,indexComplete,scannedRecords,totalRecordCount,skippedChunks,decodedBytes,paintVisibility:'unverified',textImageClipAssociation:'unavailable'};
}

/** Page preview samples are distinct from a complete regional scan of an index. */
export function readPdfPageCoverage(value:unknown,wanted:PdfCompareFrame):PdfPageCoverage{
 const f=frame(wanted),page=record(value),coverage=record(page.evidenceCoverage);
 const unknown:PdfPageCoverage={frame:f,available:false,text:{sampled:null,total:null,truncated:null},vectors:{sampledPaths:null,totalPaths:null,sampledItems:null,sourceItemsInSampledPaths:null,truncated:null},imagePlacements:null,semanticCoverage:'unknown'};
 if(page.coordinateFrame===undefined||page.evidenceCoverage===undefined)return unknown;
 pageFrame(page,f);
 const result:PdfPageCoverage={...unknown,text:{...unknown.text},vectors:{...unknown.vectors}};
 if(coverage.textBlockCount!==undefined){
  const total=count(coverage.textBlockCount);if(coverage.textExtraction!=='bounded_source_sample'||!Array.isArray(page.textEvidence)||page.textEvidence.length>128||page.textEvidence.length>total)return compareFail();
  const truncated=flag(coverage.textTruncated),ids=new Set<string>();let characters=0;
  for(const value of page.textEvidence){const block=record(value);if(typeof block.id!=='string'||!new RegExp(`^page-${f.pageNumber}-text-[1-9]\\d*$`,'u').test(block.id)||ids.has(block.id)||block.origin!=='digital_text'||typeof block.text!=='string'||!block.text.trim())return compareFail();ids.add(block.id);characters+=Array.from(block.text).length;bounds(block.bounds);}
  if(characters>12000||!truncated&&page.textEvidence.length!==total)return compareFail();
  result.text={sampled:page.textEvidence.length,total,truncated};result.available=true;
 }
 if(coverage.pathCount!==undefined){
  const total=count(coverage.pathCount);if(!Array.isArray(page.vectorEvidence)||page.vectorEvidence.length!==Math.min(total,128))return compareFail();
  let sampledItems=0,sourceItems=0,itemsTruncated=false;
  for(const [i,value] of page.vectorEvidence.entries()){
   const path=record(value);if(path.id!==`page-${f.pageNumber}-path-${i+1}`||path.origin!=='digital_vector'||path.quantityEligible!==false||!Array.isArray(path.items)||path.items.length>16)return compareFail();bounds(path.bounds);
   const itemCount=count(path.itemCount),truncated=flag(path.itemsTruncated);if(path.items.length>itemCount||truncated!==(path.items.length<itemCount))return compareFail();
   for(const value of path.items){const item=record(value),size=item.kind==='line'?2:['bezier','rectangle','quadrilateral'].includes(String(item.kind))?4:0;if(!size||!Array.isArray(item.points)||item.points.length!==size||item.points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(finite)))return compareFail();}
   sampledItems+=path.items.length;sourceItems+=itemCount;itemsTruncated||=truncated;
  }
  const truncated=flag(coverage.vectorsTruncated);if(sampledItems>512||truncated!==(page.vectorEvidence.length<total||itemsTruncated))return compareFail();
  result.vectors={sampledPaths:page.vectorEvidence.length,totalPaths:total,sampledItems,sourceItemsInSampledPaths:sourceItems,truncated};result.available=true;
 }
 if(coverage.imageCount!==undefined){result.imagePlacements=count(coverage.imageCount);result.available=true;}
 if(coverage.semanticCoverage!==undefined&&coverage.semanticCoverage!=='unavailable')return compareFail();
 result.semanticCoverage=coverage.semanticCoverage==='unavailable'?'unavailable':'unknown';return result;
}

export function pdfHybridRegionQueryRequest(side:PdfCompareSide,map:PdfHybridRegionEvidence,cell:PdfHybridRegion,cursor?:string):PdfHybridQueryRequest{
 if(pdfHybridSideKey(side)!==map.sourceKey||map.indexResultId!==side.index!.indexResultId||map.indexResultSha256!==side.index!.indexResultSha256||map.indexManifestSha256!==record(side).indexManifestSha256||!map.cells.some(candidate=>candidate.id===cell.id&&equal(candidate.bounds,cell.bounds))||cursor!==undefined&&(typeof cursor!=='string'||!cursor||cursor.length>2048))return compareFail();
 return {operation:'query',fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:map.indexResultId,indexResultSha256:map.indexResultSha256,rotation:0,bounds:[...cell.bounds],limit:128,...(cursor?{cursor}:{})};
}

export function readPdfHybridRegionQuery(value:unknown,side:PdfCompareSide,map:PdfHybridRegionEvidence,cell:PdfHybridRegion,request:PdfHybridQueryRequest):PdfHybridQueryPage{
 if(!equal(request,pdfHybridRegionQueryRequest(side,map,cell,request.cursor)))return compareFail();
 const response=compareResponse(value,'query',side.file),r=response.result,q=record(r.query),coverage=record(q.coverage),f=record(q.filters);
 bounded(r,128*1024);pageFrame(record(r.page),side.frame);
 if(!uuid(response.resultId)||!Array.isArray(r.artifacts)||r.artifacts.length||q.schemaVersion!=='drawing-document-index.v1'||q.indexResultId!==map.indexResultId||q.indexManifestSha256!==map.indexManifestSha256||q.quantityEligible!==false||!sameFrame(q.coordinateFrame,side.frame)||!equal(Object.keys(f).sort(),['bounds','rotation'])||f.rotation!==0||!equal(f.bounds,cell.bounds)||!Array.isArray(q.records)||q.records.length>request.limit||coverage.indexComplete!==map.indexComplete||coverage.totalRecordCount!==map.totalRecordCount||coverage.loadedRecordCount!==q.records.length||coverage.semanticCoverage!=='unavailable'||typeof q.pageComplete!=='boolean'||q.nextCursor!==null&&(typeof q.nextCursor!=='string'||!q.nextCursor||q.nextCursor.length>2048||q.nextCursor===request.cursor)||q.pageComplete!==(q.nextCursor===null))return compareFail();
 const seen=new Set<string>();let last=-1;
 const rows:PdfHybridQueryRow[]=q.records.map(value=>{
  const row=record(value),kind=row.kind as PdfHybridQueryRow['kind'],ordinal=count(row.ordinal,map.totalRecordCount-1),area=bounds(row.bounds);
  if(!['text','vector','image','clip','context'].includes(kind)||typeof row.id!=='string'||!new RegExp(`^pdf-${kind}:[a-f0-9]{64}$`,'u').test(row.id)||seen.has(row.id)||ordinal<=last||row.quantityEligible!==false||typeof row.layer!=='string'||row.layer.length>4096||!intersects(area,cell.bounds))return compareFail();seen.add(row.id);last=ordinal;
  const result:PdfHybridQueryRow={id:row.id,kind,ordinal,bounds:area,layer:row.layer};
  if(kind==='text'){if(typeof row.text!=='string'||row.text.length>16000)return compareFail();result.text=row.text;}
  if(kind==='vector'||kind==='clip'){if(!['line','bezier','rectangle','quadrilateral'].includes(String(row.shape)))return compareFail();result.shape=String(row.shape);}
  if(kind==='image'){if(!Array.isArray(row.transform)||row.transform.length!==6||!row.transform.every(finite))return compareFail();result.imageTransform=[...row.transform];result.pixelWidth=count(row.pixelWidth,2_147_483_647);result.pixelHeight=count(row.pixelHeight,2_147_483_647);}
  return result;
 });
 return {resultId:response.resultId,sha256:response.sha256,sourceKey:map.sourceKey,regionId:cell.id,rows,nextCursor:q.nextCursor as string|null,terminal:q.pageComplete as boolean,indexComplete:map.indexComplete,totalRecordCount:map.totalRecordCount,request:{...request,bounds:[...request.bounds]}};
}

/** Canonical page-point analysis bounds. A display-pixel rectangle is never accepted. */
export function pdfHybridComparisonAreas(sides:PdfCompareSide[],matrix:readonly number[],comparisonBounds:readonly number[],selectedBounds?:readonly number[],requestedBounds?:readonly number[]):[PdfHybridBounds|null,PdfHybridBounds|null]{
 if(sides.length!==2||matrix.length!==6||!matrix.every(finite))return compareFail();
 const frames=sides.map(side=>frame(side.frame)),coverage=bounds(comparisonBounds,true),chosen=selectedBounds===undefined?coverage:bounds(selectedBounds,true);
 if(chosen[0]<coverage[0]||chosen[1]<coverage[1]||chosen[2]>coverage[2]||chosen[3]>coverage[3])return compareFail();
 const intersect=(a:readonly number[],b:readonly number[]):PdfHybridBounds|null=>{const v:PdfHybridBounds=[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];return v[0]<v[2]&&v[1]<v[3]?v:null;};
 const page=intersect(chosen,[0,0,frames[0].width,frames[0].height]),primary=page&&requestedBounds!==undefined?intersect(page,bounds(requestedBounds,true)):page;if(!primary)return[null,null];
 const [a,b,c,d,e,f]=matrix,det=a*d-b*c;if(!Number.isFinite(det)||Math.abs(det)<1e-8)return compareFail();
 const corners=[[primary[0],primary[1]],[primary[2],primary[1]],[primary[0],primary[3]],[primary[2],primary[3]]].map(([x,y])=>[(d*(x-e)-c*(y-f))/det,(-b*(x-e)+a*(y-f))/det]);
 if(corners.some(point=>point.some(value=>!finite(value))))return compareFail();
 const secondary=intersect([Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))],[0,0,frames[1].width,frames[1].height]);
 return[primary,secondary];
}
export function pdfHybridAnalyzeRequest(side:PdfCompareSide,area:readonly number[]):PdfHybridAnalyzeRequest{
 pdfHybridSideKey(side);const selected=bounds(area,true),f=frame(side.frame);if(selected[0]<0||selected[1]<0||selected[2]>f.width||selected[3]>f.height)return compareFail();
 return{operation:'analyze',fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:side.index!.indexResultId,indexResultSha256:side.index!.indexResultSha256,expectedPageFingerprint:f.pageFingerprint,rotation:0,bounds:selected,gridColumns:4,gridRows:4};
}
/** The caller already verified the manifest bytes through the visual stored reader. */
export function pdfHybridStoredExpectation(value:unknown,side:PdfCompareSide,projectId:string,resourceIds:readonly string[]):PdfHybridStoredExpectation{
 const response=compareResponse(value,'index',side.file),result=response.result,index=record(result.index),source=record(result.source),summary=record(index.summary);
 if(!side.index||response.resultId!==side.index.indexResultId||response.sha256!==side.index.indexResultSha256||index.manifestSha256!==side.indexManifestSha256
  ||result.projectId!==projectId||source.projectId!==projectId||!resourceIds.includes(side.file.resourceId)||!['drawing-document-index.v1','drawing-document-index.v2'].includes(String(index.schemaVersion))
  ||typeof index.parserProfile!=='string'||!index.parserProfile||!sameFrame(record(result.page).coordinateFrame,side.frame))return compareFail();
 return{schema:index.schemaVersion as PdfHybridStoredExpectation['schema'],projectId,parserProfile:index.parserProfile,recordCount:count(summary.recordCount,1_000_000),complete:flag(summary.complete)};
}
export function readStoredPdfHybridRegionEvidence(value:unknown,side:PdfCompareSide,request:PdfHybridAnalyzeRequest,expected:PdfHybridStoredExpectation):PdfHybridRegionEvidence{
 if(!equal(request,pdfHybridAnalyzeRequest(side,request.bounds)))return compareFail();
 // Capacity failures carry no source evidence. This only chooses explanatory
 // copy for the exact awaited request; it grants no data or OCR capability.
 const failed=record(value),failure=record(failed.result);
 if(uuid(failed.resultId)&&sealedSha(failed.sha256)&&failure.ok===false&&failure.kind==='drawing_document'&&failure.capabilityStatus==='requires_capacity'&&failure.quantityEligible===false&&Array.isArray(failure.artifacts)&&failure.artifacts.length===0&&failure.hybrid===undefined)throw new PdfHybridCapacityError();
 const parsed=readPdfHybridRegionEvidence(value,side),response=compareResponse(value,'analyze',side.file),h=record(response.result.hybrid),source=record(response.result.source);
 if(response.result.projectId!==expected.projectId||source.projectId!==expected.projectId||h.parserProfile!==expected.parserProfile||parsed.totalRecordCount!==expected.recordCount||parsed.indexComplete!==expected.complete
  ||!equal(parsed.bounds,request.bounds)||parsed.columns!==request.gridColumns||parsed.rows!==request.gridRows)return compareFail();
 return parsed;
}
export function readStoredPdfHybridRegionQuery(value:unknown,side:PdfCompareSide,map:PdfHybridRegionEvidence,cell:PdfHybridRegion,request:PdfHybridQueryRequest,expected:PdfHybridStoredExpectation):PdfHybridQueryPage{
 const response=compareResponse(value,'query',side.file),q=record(response.result.query),source=record(response.result.source);
 if(response.result.projectId!==expected.projectId||source.projectId!==expected.projectId||map.totalRecordCount!==expected.recordCount||map.indexComplete!==expected.complete
  ||(expected.schema==='drawing-document-index.v2'?q.storageSchemaVersion!=='drawing-document-index.v2':q.storageSchemaVersion!==undefined))return compareFail();
 return readPdfHybridRegionQuery(value,side,map,cell,request);
}
