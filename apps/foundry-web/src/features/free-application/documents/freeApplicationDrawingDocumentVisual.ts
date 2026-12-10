import type {CadReviewCoordinateFrame,PlatformApplicationLaunchResponse} from "#shared/applications";
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200;
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
function fail():never{throw new Error("The PDF comparison or regional analysis source binding changed.");}
function reference(raw:unknown){const r=object(raw);if(!id(r.fileId)||!sha(r.expectedSourceSha256)||!integer(r.pageNumber,1,500)||!uuid(r.indexResultId)||!sha(r.indexResultSha256))fail();return r;}
function bounds(value:unknown){if(!Array.isArray(value)||value.length!==4||Array.from(value).some(n=>typeof n!=="number"||!Number.isFinite(n)||Math.abs(n)>1_000_000)||value[0]>=value[2]||value[1]>=value[3])fail();}
const same=(a:unknown,b:unknown):boolean=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]))
 ||!!a&&!!b&&!Array.isArray(a)&&!Array.isArray(b)&&typeof a==="object"&&typeof b==="object"&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>same(v,object(b)[k]));
function bounded(value:unknown,limit:number){if(new TextEncoder().encode(JSON.stringify(value)).length>limit)fail();}
function fixedScale(value:unknown){
 if(typeof value!=="number"||!Number.isFinite(value)||value<=0||value>4)fail();
 const floats=new Float32Array([value]),bits=new Uint32Array(floats.buffer);if(floats[0]!>value)bits[0]=bits[0]!-1;
 const actual=floats[0]!;if(actual<=0||!Number.isFinite(actual))fail();return actual;
}
function fixedSampling(options:Record<string,unknown>,comparison:Record<string,unknown>,primary:Record<string,unknown>,frame:(value:unknown)=>CadReviewCoordinateFrame){
 const requested=options.pixelsPerPagePoint;
 if(requested===undefined){if(Object.hasOwn(comparison,"requestedPixelsPerPagePoint"))fail();return;}
 const scale=fixedScale(requested),m=comparison.imageToPage;
 if(comparison.requestedPixelsPerPagePoint!==requested||comparison.pixelsPerPagePoint!==scale||!Array.isArray(m)||m.length!==6
  ||Array.from({length:6},(_,i)=>m[i]).some(n=>typeof n!=="number"||!Number.isFinite(n))||m[0]!==1/scale||m[1]!==0||m[2]!==0||m[3]!==-1/scale)fail();
 const f=frame(primary.coordinateFrame),expected=options.bounds??[0,0,f.width,f.height];
 if(!same(comparison.requestedBounds,expected)||comparison.renderScope!==(options.bounds===undefined?"page_overview":"selected_region"))fail();
 bounds(comparison.bounds);const extent=comparison.bounds as number[],roi=expected as number[],near=(a:number,b:number)=>Math.abs(a-b)<=1e-6;
 if(!near(extent[0]!,m[4])||!near(extent[3]!,m[5])||!near(extent[2]!,m[4]+Number(comparison.pixelWidth)/scale)||!near(extent[1]!,m[5]-Number(comparison.pixelHeight)/scale))fail();
 const boundary=(actual:number,logical:number,start:boolean)=>{
  const ordinary=start?Math.floor(logical):Math.ceil(logical),adjacent=start?Math.ceil(logical):Math.floor(logical);
  return near(actual,ordinary)||Math.abs(logical-adjacent)<=.001001&&near(actual,adjacent);
 };
 const x=m[4]*scale,y=(f.height-m[5])*scale;
 if(!boundary(x,roi[0]!*scale,true)||!boundary(y,(f.height-roi[3]!)*scale,true)
  ||!boundary(x+Number(comparison.pixelWidth),roi[2]!*scale,false)||!boundary(y+Number(comparison.pixelHeight),(f.height-roi[1]!)*scale,false))fail();
}

/** These two read-only operations retain the publication's existing file grants. */
export function validateDrawingDocumentVisualRequest(input:Record<string,unknown>,allowedResources:readonly string[]){
 reference(input);bounded(input,32*1024);
 if(input.rotation!==undefined&&input.rotation!==0)fail();
 if(input.operation==="analyze"){
  if(!sha(input.expectedPageFingerprint)||["kinds","layer","text","limit","cursor","scanRecords"].some(key=>input[key]!==undefined))fail();
  for(const key of ["gridRows","gridColumns"])if(input[key]!==undefined&&!integer(input[key],1,8))fail();
  if(input.bounds!==undefined)bounds(input.bounds);return;
 }
 const c=object(input.comparison),secondary=reference(c.secondary),pair=object(c.sheetPairing),alignment=object(c.alignment);
 if(input.operation!=="compare_visual"||c.mode!=="visual"||!id(secondary.sourceResourceId)||!allowedResources.includes(secondary.sourceResourceId)
  ||pair.mode!=="manual"||pair.confirmed!==true||typeof pair.note!=="string"||!pair.note.trim()||pair.note.length>1000
  ||alignment.mode!=="manual_affine"||alignment.confirmed!==true||typeof alignment.note!=="string"||!alignment.note||alignment.note.length>1000
  ||!Array.isArray(alignment.matrix)||alignment.matrix.length!==6||alignment.matrix.some((n,i)=>typeof n!=="number"||!Number.isFinite(n)||Math.abs(n)>(i<4?1000:1_000_000)))fail();
 const m=alignment.matrix as number[];if(Math.abs(m[0]!*m[3]!-m[1]!*m[2]!)<1e-8)fail();
 for(const [key,min,max] of [["pixelTolerance",0,64],["registrationTolerancePixels",0,2],["minRegionPixels",1,1024]] as const)if(c[key]!==undefined&&!integer(c[key],min,max))fail();
 if(c.pixelsPerPagePoint!==undefined)fixedScale(c.pixelsPerPagePoint);
 if(c.bounds!==undefined)bounds(c.bounds);
 if(c.excludedBounds!==undefined){if(!Array.isArray(c.excludedBounds)||c.excludedBounds.length>8)fail();c.excludedBounds.forEach(bounds);}
}

export function filterDrawingDocumentVisualResult(input:Record<string,unknown>,result:Record<string,unknown>,launch:PlatformApplicationLaunchResponse,
 frame:(value:unknown)=>CadReviewCoordinateFrame){
 bounded(result,160*1024);
 if(result.ok!==true||result.kind!=="drawing_document"||result.operation!==input.operation||result.quantityEligible!==false||result.requiresHumanReview!==true)fail();
 const primary=object(result.source),options=object(input.comparison),secondaryRef=object(options.secondary);
 const sources=input.operation==="compare_visual"?[[primary,input],[object(result.secondarySource),secondaryRef]]:[[primary,input]];
 for(const [s,r] of sources){if(s!.sourceScope!=="project_file"||s!.projectId!==launch.binding.projectId||!id(s!.resourceId)||!launch.bridge.resourceIds.includes(s!.resourceId)
  ||s!.fileId!==r!.fileId||s!.sourceSha256!==r!.expectedSourceSha256||!integer(s!.sizeBytes,1,32*1024*1024))fail();}
 if(input.operation==="analyze"){
  const hybrid=object(result.hybrid),f=frame(object(result.page).coordinateFrame);
  if(hybrid.schemaVersion!=="drawing-document-hybrid-analysis.v1"||hybrid.indexResultId!==input.indexResultId||!sha(hybrid.indexManifestSha256)
   ||hybrid.canonicalPageFingerprint!==input.expectedPageFingerprint||frame(hybrid.canonicalCoordinateFrame).pageFingerprint!==input.expectedPageFingerprint
   ||f.pageNumber!==input.pageNumber||!same(f,frame(hybrid.coordinateFrame))||hybrid.mayExecuteOcr!==false||hybrid.mayExecuteVlm!==false
   ||hybrid.quantityEligible!==false||hybrid.requiresHumanReview!==true||object(hybrid.coverage).scanComplete!==true
   ||!Array.isArray(hybrid.cells)||hybrid.cells.length>64||!Array.isArray(result.artifacts)||result.artifacts.length)fail();
  return result;
 }
 const comparison=object(result.comparison),alignment=object(options.alignment);
 for(const [s,r] of sources){if(s!.sourceResourceId!==s!.resourceId||r!.sourceResourceId!==undefined&&s!.resourceId!==r!.sourceResourceId
  ||["fileId","expectedSourceSha256","pageNumber","indexResultId","indexResultSha256"].some(key=>s![key]!==r![key])
  ||!sha(s!.indexManifestSha256)||frame(s!.coordinateFrame).pageNumber!==r!.pageNumber)fail();}
 if(result.engineeringChangeProven!==false||comparison.schemaVersion!=="drawing-document-visual-comparison.v1"||comparison.quantityEligible!==false||comparison.requiresHumanReview!==true
  ||comparison.completeAtRenderResolution!==true||!sha(comparison.comparisonSha256)||!same(comparison.matrix,alignment.matrix)
  ||!same(comparison.alignment,options.alignment)||!same(comparison.sheetPairing,options.sheetPairing)
  ||!integer(comparison.pixelWidth,1,1280)||!integer(comparison.pixelHeight,1,1280)||!Array.isArray(comparison.regions)||comparison.regions.length>128
  ||!Array.isArray(result.artifacts)||result.artifacts.length!==3)fail();
 const expectedFrames=sources.map(([s])=>{const {pageFingerprint:_,...f}=frame(s!.coordinateFrame);return f;});
 if(!same(comparison.frames,expectedFrames))fail();
 fixedSampling(options,comparison,primary,frame);
 for(const [i,value] of result.artifacts.entries()){const a=object(value),p=object(a.payload);
  if(a.kind!=="drawing_document_visual_comparison"||a.role!==["primary","secondary_aligned","difference"][i]||a.comparisonSha256!==comparison.comparisonSha256
   ||p.kind!=="tool_result_artifact"||p.mediaType!=="image/png"||!sha(p.sha256)||!integer(p.sizeBytes,33,6*1024*1024))fail();}
 return result;
}
