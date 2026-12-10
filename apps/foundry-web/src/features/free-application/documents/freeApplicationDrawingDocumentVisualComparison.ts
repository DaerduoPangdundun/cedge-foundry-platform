import type {CadReviewCoordinateFrame, DrawingDocumentStoredIndexManifest} from '#shared/applications';

type Obj=Record<string,unknown>;
type Bounds=[number,number,number,number];
type Matrix=[number,number,number,number,number,number];
export type DrawingDocumentVisualComparisonRole='primary'|'secondary_aligned'|'difference';
export interface DrawingDocumentVisualComparisonSource {
 projectId:string;resourceId:string;fileId:string;fileName:string;sourceSha256:string;sizeBytes:number;
}
export interface DrawingDocumentVisualComparisonExpectedSide {
 source:DrawingDocumentVisualComparisonSource;indexResultId:string;indexResultSha256:string;indexManifestSha256:string;manifest:DrawingDocumentStoredIndexManifest;
}
export interface DrawingDocumentVisualComparisonExpected {
 /** An independently opened stored original input, projected by the Host. Never derive this from the result. */
 request:Record<string,unknown>;projectId:string;resourceIds:readonly string[];
 primary:DrawingDocumentVisualComparisonExpectedSide;secondary:DrawingDocumentVisualComparisonExpectedSide;
}
export interface DrawingDocumentVisualComparisonRegion {
 id:string;bounds:Bounds;pixelBounds:Bounds;removedPixels:number;addedPixels:number;
 status:'changed_pixels'|'removed_ink'|'added_ink';quantityEligible:false;requiresHumanReview:true;
}
export interface DrawingDocumentVisualComparison {
 comparisonSha256:string;primaryFrame:CadReviewCoordinateFrame;secondaryFrame:CadReviewCoordinateFrame;
 bounds:Bounds;imageToPage:Matrix;pixelWidth:number;pixelHeight:number;regions:DrawingDocumentVisualComparisonRegion[];
 artifacts:{role:DrawingDocumentVisualComparisonRole;artifactIndex:0|1|2;payload:{kind:'tool_result_artifact';mediaType:'image/png';sha256:string;sizeBytes:number}}[];
}
const roles=['primary','secondary_aligned','difference'] as const,MAX_EDGE=1280,TILE=16;
function fail():never{throw new Error('The current visual comparison no longer matches its authorized sources, sampling grid or sealed images.');}
function object(v:unknown):Obj{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();return v as Obj;}
function keys(v:unknown,required:readonly string[],optional:readonly string[]=[]):Obj{const o=object(v),allowed=new Set([...required,...optional]);if(required.some(k=>!Object.hasOwn(o,k))||Object.keys(o).some(k=>!allowed.has(k)))fail();return o;}
function finite(v:unknown):v is number{return typeof v==='number'&&Number.isFinite(v);}
function number(v:unknown,min:number,max:number):number{if(!finite(v)||v<min||v>max)fail();return v;}
function integer(v:unknown,min:number,max:number):number{const n=number(v,min,max);if(!Number.isSafeInteger(n))fail();return n;}
function text(v:unknown,max:number):string{if(typeof v!=='string'||!v.length||v.length>max||/[\x00-\x1f\x7f]/u.test(v))fail();return v;}
function sha(v:unknown):string{if(typeof v!=='string'||!/^[a-f0-9]{64}$/u.test(v))fail();return v;}
function uuid(v:unknown):string{if(typeof v!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v))fail();return v;}
function array(v:unknown,max:number):unknown[]{if(!Array.isArray(v)||v.length>max||Array.from({length:v.length},(_,i)=>i).some(i=>!Object.hasOwn(v,i)))fail();return v;}
function numbers(v:unknown,n:number):number[]{const a=array(v,n);if(a.length!==n||!a.every(finite))fail();return a as number[];}
function bounds(v:unknown,positive=true):Bounds{const a=numbers(v,4);if(a.some(n=>Math.abs(n)>1_000_000)||(positive?(a[0]!>=a[2]!||a[1]!>=a[3]!):a[0]!>a[2]!||a[1]!>a[3]!))fail();return a as Bounds;}
function same(a:unknown,b:unknown):boolean{if(Object.is(a,b))return true;if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>Object.hasOwn(b,i)&&same(v,b[i]));if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){const x=Object.keys(a),y=Object.keys(b);return x.length===y.length&&x.every(k=>Object.hasOwn(b,k)&&same((a as Obj)[k],(b as Obj)[k]));}return false;}
function jsonBound(v:unknown,max:number){let nodes=0;const seen=new Set<object>();const visit=(x:unknown,depth:number):void=>{if(++nodes>40000||depth>32)fail();if(x===null||typeof x==='string'||typeof x==='boolean')return;if(finite(x))return;if(!x||typeof x!=='object'||seen.has(x))fail();seen.add(x);if(Array.isArray(x)){for(const value of array(x,40000))visit(value,depth+1);}else{for(const [k,value] of Object.entries(object(x))){if(k.length>256)fail();visit(value,depth+1);}}seen.delete(x);};visit(v,0);if(new TextEncoder().encode(JSON.stringify(v)).length>max)fail();}
function frame(v:unknown):CadReviewCoordinateFrame{const f=keys(v,['coordinateSystem','pageNumber','pageFingerprint','width','height','rotation','cropBox']);if(f.coordinateSystem!=='page-points-y-up'||![0,90,180,270].includes(f.rotation as number))fail();return {coordinateSystem:'page-points-y-up',pageNumber:integer(f.pageNumber,1,500),pageFingerprint:sha(f.pageFingerprint),width:number(f.width,Number.MIN_VALUE,1_000_000),height:number(f.height,Number.MIN_VALUE,1_000_000),rotation:f.rotation as CadReviewCoordinateFrame['rotation'],cropBox:bounds(f.cropBox)};}
function physical(f:CadReviewCoordinateFrame){const {pageFingerprint:_,...rest}=f;return rest;}
function nativeScale(value:number):number{const v=new DataView(new ArrayBuffer(4));v.setFloat32(0,value);if(v.getFloat32(0)>value)v.setUint32(0,v.getUint32(0)-1);return v.getFloat32(0);}
function ulp(value:number):number{const v=new DataView(new ArrayBuffer(4));v.setFloat32(0,value);v.setUint32(0,v.getUint32(0)+1);return v.getFloat32(0)-value;}
function near(a:number,b:number){return Math.abs(a-b)<=1.000001e-6;}
function frozen<T>(v:T):T{if(v&&typeof v==='object'){for(const child of Object.values(v))frozen(child);Object.freeze(v);}return v;}

/** Read-only Host validator. It issues no source grant, URL, page result or picking/quantity qualification.
 * PNG bytes must still pass the existing CadReviewRaster strict decoder using every returned seal/dimension. */
export function readDrawingDocumentVisualComparison(value:unknown,expected:DrawingDocumentVisualComparisonExpected):DrawingDocumentVisualComparison{
 jsonBound(value,160*1024);
 const e=keys(expected,['request','projectId','resourceIds','primary','secondary']);text(e.projectId,200);const resources=array(e.resourceIds,256).map(v=>text(v,200));if(new Set(resources).size!==resources.length)fail();
 const input=keys(e.request,['operation','fileId','expectedSourceSha256','pageNumber','indexResultId','indexResultSha256','comparison'],['rotation','sourceResourceId']);
 if(input.operation!=='compare_visual'||input.rotation!==undefined&&input.rotation!==0)fail();
 const options=keys(input.comparison,['mode','secondary','sheetPairing','alignment'],['bounds','excludedBounds','pixelTolerance','registrationTolerancePixels','minRegionPixels','pixelsPerPagePoint']);if(options.mode!=='visual')fail();
 const secondaryRef=keys(options.secondary,['sourceResourceId','fileId','expectedSourceSha256','pageNumber','indexResultId','indexResultSha256']);
 const pair=keys(options.sheetPairing,['mode','confirmed','note']),alignment=keys(options.alignment,['mode','confirmed','note','matrix']);
 if(pair.mode!=='manual'||pair.confirmed!==true||alignment.mode!=='manual_affine'||alignment.confirmed!==true)fail();
 const note=(v:unknown)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>1000)fail();return v.trim();};
 const pairing={mode:'manual',confirmed:true,note:note(pair.note)},aligned={mode:'manual_affine',confirmed:true,note:note(alignment.note),matrix:numbers(alignment.matrix,6) as Matrix};
 const [a,b,c,d,tx,ty]=aligned.matrix;if(aligned.matrix.some((v,i)=>Math.abs(v)>(i<4?1000:1_000_000))||Math.abs(a*d-b*c)<1e-8)fail();
 const pixelTolerance=options.pixelTolerance===undefined?16:integer(options.pixelTolerance,0,64),registrationTolerance=options.registrationTolerancePixels===undefined?1:integer(options.registrationTolerancePixels,0,2),minimum=options.minRegionPixels===undefined?4:integer(options.minRegionPixels,1,1024);
 const excluded=(options.excludedBounds===undefined?[]:array(options.excludedBounds,8)).map(v=>bounds(v,false));
 const r=keys(value,['ok','kind','operation','projectId','source','secondarySource','comparison','artifacts','quantityEligible','requiresHumanReview','engineeringChangeProven']);
 if(r.ok!==true||r.kind!=='drawing_document'||r.operation!=='compare_visual'||r.projectId!==e.projectId||r.quantityEligible!==false||r.requiresHumanReview!==true||r.engineeringChangeProven!==false)fail();
 const sources=[r.source,r.secondarySource],refs=[input,secondaryRef],sides=[e.primary,e.secondary];const frames:CadReviewCoordinateFrame[]=[];let sourceBytes=0;
 for(let index=0;index<2;index++){
  const side=keys(sides[index],['source','indexResultId','indexResultSha256','indexManifestSha256','manifest']),s=keys(side.source,['projectId','resourceId','fileId','fileName','sourceSha256','sizeBytes']);
  const ref=refs[index]!,m=object(side.manifest),header=object(m.header),f=frame(m.coordinateFrame);
  if(s.projectId!==e.projectId||!resources.includes(text(s.resourceId,200))||text(s.fileId,200)!==ref.fileId||sha(s.sourceSha256)!==ref.expectedSourceSha256||(index===1||ref.sourceResourceId!==undefined)&&s.resourceId!==ref.sourceResourceId
   ||uuid(side.indexResultId)!==ref.indexResultId||sha(side.indexResultSha256)!==ref.indexResultSha256||!['drawing-document-index.v1','drawing-document-index.v2'].includes(String(m.schemaVersion))||header.type!=='header'||header.schemaVersion!=='drawing-document-index.v1'||header.parserVersion!=='1.27.2.3'
   ||header.sourceSha256!==s.sourceSha256||header.pageNumber!==integer(ref.pageNumber,1,500)||f.pageNumber!==ref.pageNumber||!same(header.coordinateFrame,physical(f)))fail();
  text(s.fileName,1000);text(header.parserProfile,256);sha(side.indexManifestSha256);sourceBytes+=integer(s.sizeBytes,1,32*1024*1024);
  const source=keys(sources[index],['sourceScope','projectId','resourceId','sourceResourceId','fileId','fileName','sourceSha256','expectedSourceSha256','sizeBytes','pageNumber','indexResultId','indexResultSha256','indexManifestSha256','parserProfile','coordinateFrame']);
  if(source.sourceScope!=='project_file'||source.sourceResourceId!==s.resourceId||source.expectedSourceSha256!==s.sourceSha256||source.indexResultId!==side.indexResultId||source.indexResultSha256!==side.indexResultSha256||source.indexManifestSha256!==side.indexManifestSha256||source.parserProfile!==header.parserProfile||source.pageNumber!==f.pageNumber||!same(frame(source.coordinateFrame),f))fail();
  for(const key of ['projectId','resourceId','fileId','fileName','sourceSha256','sizeBytes'])if(source[key]!==s[key])fail();frames.push(f);
 }
 if(sourceBytes>32*1024*1024)fail();
 const primaryFrame=frames[0]!,secondaryFrame=frames[1]!,roi=options.bounds===undefined?[0,0,primaryFrame.width,primaryFrame.height] as Bounds:bounds(options.bounds);
 if(roi[0]<0||roi[1]<0||roi[2]>primaryFrame.width||roi[3]>primaryFrame.height)fail();
 const required=['ok','schemaVersion','frames','renderer','matrix','bounds','requestedBounds','pixelWidth','pixelHeight','pixelsPerPagePoint','renderScope','pixelTolerance','registrationTolerancePixels','comparablePixels','totalPixels','completeAtRenderResolution','regions','regionCount','regionsTruncated','removedPixels','addedPixels','changedPixels','suppressedSmallRegionPixels','quantityEligible','requiresHumanReview','imageToPage','render','comparisonSha256','sheetPairing','alignment','excludedBounds','limitations'];
 const comparison=keys(r.comparison,required,['resourceUsage',...(options.pixelsPerPagePoint===undefined?[]:['requestedPixelsPerPagePoint'])]);
 if(comparison.ok!==true||comparison.schemaVersion!=='drawing-document-visual-comparison.v1'||comparison.quantityEligible!==false||comparison.requiresHumanReview!==true||comparison.completeAtRenderResolution!==true||!same(comparison.frames,frames.map(physical))||!same(comparison.matrix,aligned.matrix)||!same(comparison.alignment,aligned)||!same(comparison.sheetPairing,pairing)||!same(comparison.excludedBounds,excluded)||comparison.pixelTolerance!==pixelTolerance||comparison.registrationTolerancePixels!==registrationTolerance)fail();
 array(comparison.limitations,16).forEach(v=>text(v,1000));const renderer=keys(comparison.renderer,['name','version','imaging','imagingVersion']);if(renderer.name!=='pymupdf'||renderer.version!=='1.27.2.3'||renderer.imaging!=='Pillow'||renderer.imagingVersion!=='12.3.0')fail();
 if(comparison.resourceUsage!==undefined){const usage=keys(comparison.resourceUsage,['peakRssKiB','protection'],['cpuSeconds']);if(usage.peakRssKiB!==null)number(usage.peakRssKiB,0,Number.MAX_SAFE_INTEGER);text(usage.protection,128);if(usage.cpuSeconds!==undefined)number(usage.cpuSeconds,0,Number.MAX_SAFE_INTEGER);}
 const width=integer(comparison.pixelWidth,1,MAX_EDGE),height=integer(comparison.pixelHeight,1,MAX_EDGE),total=integer(comparison.totalPixels,1,MAX_EDGE*MAX_EDGE);if(total!==width*height)fail();
 const comparable=integer(comparison.comparablePixels,1,total),removed=integer(comparison.removedPixels,0,comparable),added=integer(comparison.addedPixels,0,comparable),changed=integer(comparison.changedPixels,0,comparable),suppressed=integer(comparison.suppressedSmallRegionPixels,0,removed+added);
 if(changed<Math.max(removed,added)||changed>removed+added||minimum===1&&suppressed!==0)fail();
 if(!same(comparison.requestedBounds,roi)||comparison.renderScope!==(options.bounds===undefined?'page_overview':'selected_region'))fail();
 const scale=number(comparison.pixelsPerPagePoint,Number.MIN_VALUE,4);if(Math.fround(scale)!==scale)fail();
 const det=a*d-b*c,inverse=[d/det,-b/det,-c/det,a/det,(c*ty-d*tx)/det,(b*tx-a*ty)/det];if(!inverse.every(finite))fail();
 const corners=[roi[0],roi[2]].flatMap(x=>[roi[1],roi[3]].map(y=>[inverse[0]!*x+inverse[2]!*y+inverse[4]!,inverse[1]!*x+inverse[3]!*y+inverse[5]!]));
 const source=[Math.max(0,Math.min(...corners.map(p=>p[0]!))),Math.max(0,Math.min(...corners.map(p=>p[1]!))),Math.min(secondaryFrame.width,Math.max(...corners.map(p=>p[0]!))),Math.min(secondaryFrame.height,Math.max(...corners.map(p=>p[1]!)))];
 if(source[0]!>=source[2]!||source[1]!>=source[3]!)fail();const trace=a*a+b*b+c*c+d*d,norm=Math.sqrt((trace+Math.sqrt(Math.max(0,trace*trace-4*det*det)))/2);
 const ceiling=nativeScale(Math.min(4,(MAX_EDGE-8)/Math.max(roi[2]-roi[0],roi[3]-roi[1]),(MAX_EDGE-8)/(Math.max(source[2]!-source[0]!,source[3]!-source[1]!)*norm)));if(!finite(ceiling)||ceiling<=0)fail();
 if(options.pixelsPerPagePoint!==undefined){const requested=number(options.pixelsPerPagePoint,Number.MIN_VALUE,4);if(requested>ceiling||scale!==nativeScale(requested)||comparison.requestedPixelsPerPagePoint!==requested)fail();}
 else{let lower=ceiling;for(let i=0;i<4;i++)lower=nativeScale(lower*.99);if(scale>ceiling+ulp(ceiling)||scale<lower-4*ulp(lower))fail();}
 const mapping=numbers(comparison.imageToPage,6) as Matrix,extent=bounds(comparison.bounds);
 if(mapping[0]!==1/scale||mapping[1]!==0||mapping[2]!==0||mapping[3]!==-1/scale||![mapping[4],mapping[5]-height/scale,mapping[4]+width/scale,mapping[5]].every((v,i)=>near(extent[i]!,v)))fail();
 const boundary=(actual:number,logical:number,start:boolean)=>{const regular=start?Math.floor(logical):Math.ceil(logical),adjacent=start?Math.ceil(logical):Math.floor(logical);return Math.abs(actual-regular)<=1e-6||Math.abs(logical-adjacent)<=.001001&&Math.abs(actual-adjacent)<=1e-6;};
 const x=mapping[4]*scale,y=(primaryFrame.height-mapping[5])*scale;
 if(!boundary(x,roi[0]*scale,true)||!boundary(y,(primaryFrame.height-roi[3])*scale,true)||!boundary(x+width,roi[2]*scale,false)||!boundary(y+height,(primaryFrame.height-roi[1])*scale,false))fail();
 const regions=array(comparison.regions,128),count=integer(comparison.regionCount,0,Math.ceil(width/TILE)*Math.ceil(height/TILE));
 if(regions.length!==Math.min(count,128)||comparison.regionsTruncated!==(count>128))fail();let oldSum=0,newSum=0,lowerUnion=0,upperUnion=0,previous:number[]|undefined;
 for(let i=0;i<regions.length;i++){const region=keys(regions[i],['id','bounds','pixelBounds','removedPixels','addedPixels','status','quantityEligible','requiresHumanReview']);if(region.id!==`visual-region-${i+1}`||region.quantityEligible!==false||region.requiresHumanReview!==true)fail();
  const p=numbers(region.pixelBounds,4),b=bounds(region.bounds),left=integer(p[0],0,width-1),top=integer(p[1],0,height-1),right=integer(p[2],left+1,width),bottom=integer(p[3],top+1,height);
  if(left%TILE||top%TILE||right!==width&&right%TILE||bottom!==height&&bottom%TILE)fail();const area=(right-left)*(bottom-top),old=integer(region.removedPixels,0,area),fresh=integer(region.addedPixels,0,area),sum=old+fresh;
  if(!sum||sum<minimum||region.status!==(old&&fresh?'changed_pixels':old?'removed_ink':'added_ink')||![mapping[4]+left/scale,mapping[5]-bottom/scale,mapping[4]+right/scale,mapping[5]-top/scale].every((v,k)=>near(b[k]!,v)))fail();
  const order=[-sum,top,left];if(previous&&(order[0]!<previous[0]!||order[0]===previous[0]&&(order[1]!<previous[1]!||order[1]===previous[1]&&order[2]!<previous[2]!)))fail();previous=order;oldSum+=old;newSum+=fresh;lowerUnion+=Math.max(old,fresh);upperUnion+=Math.min(area,sum);
 }
 const rest=removed+added-oldSum-newSum,unreturned=rest-suppressed;if(oldSum>removed||newSum>added||changed<lowerUnion+Math.ceil(rest/2)||changed>upperUnion+rest||(count<=128?unreturned!==0:unreturned<(count-128)*minimum)||count>Math.floor((removed+added-suppressed)/minimum))fail();
 const render=keys(comparison.render,['sizeBytes','parts']),parts=array(render.parts,3),artifacts=array(r.artifacts,3),comparisonSha256=sha(comparison.comparisonSha256);if(parts.length!==3||artifacts.length!==3)fail();let totalPng=0;
 const output=artifacts.map((value,index)=>{const artifact=keys(value,['kind','role','comparisonSha256','payload']),payload=keys(artifact.payload,['kind','blobRef','sha256','sizeBytes','mediaType']),part=keys(parts[index],['role','sha256','sizeBytes']);const size=integer(payload.sizeBytes,33,6*1024*1024),digest=sha(payload.sha256);
  if(artifact.kind!=='drawing_document_visual_comparison'||artifact.role!==roles[index]||artifact.comparisonSha256!==comparisonSha256||payload.kind!=='tool_result_artifact'||payload.mediaType!=='image/png'||typeof payload.blobRef!=='string'||!/^(?:local|s3|oss):\/\/platform-blobs\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)*$/u.test(payload.blobRef)||!payload.blobRef.endsWith(digest)||payload.blobRef.split('/').some(p=>p==='.'||p==='..')||payload.blobRef.length>2048||part.role!==roles[index]||part.sha256!==digest||part.sizeBytes!==size)fail();totalPng+=size;
  return {role:roles[index]!,artifactIndex:index as 0|1|2,payload:{kind:'tool_result_artifact' as const,mediaType:'image/png' as const,sha256:digest,sizeBytes:size}};});
 if(integer(render.sizeBytes,99,6*1024*1024)!==totalPng)fail();
 return frozen(structuredClone({comparisonSha256,primaryFrame,secondaryFrame,bounds:extent,imageToPage:mapping,pixelWidth:width,pixelHeight:height,regions:regions as unknown as DrawingDocumentVisualComparisonRegion[],artifacts:output}));
}
