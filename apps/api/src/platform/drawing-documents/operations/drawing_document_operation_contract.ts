export const DRAWING_OPERATIONS={files:"platform.drawing-documents.files.v1",inspect:"platform.drawing-documents.inspect.v1",page:"platform.drawing-documents.page.submit.v1",region:"platform.drawing-documents.region.submit.v1",index:"platform.drawing-documents.index.submit.v1",
  status:"platform.drawing-documents.job.status.v1",cancel:"platform.drawing-documents.job.cancel.v1",artifact:"platform.drawing-documents.artifact.inspect.v1",chunk:"platform.drawing-documents.artifact.read-chunk.v1",query:"platform.drawing-documents.index.query.v1",text:"platform.drawing-documents.index.text.v1"};
export type DrawingOperationAction=keyof typeof DRAWING_OPERATIONS;
const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"},positive={type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER-1},coordinate={type:"number",minimum:-1e6,maximum:1e6};
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,required,properties});
const bounds={type:"array",items:coordinate,minItems:4,maxItems:4},point={type:"array",items:coordinate,minItems:2,maxItems:2};
const rotation={enum:[0,90,180,270]},pageNumber={type:"integer",minimum:1,maximum:500};
export const drawingPinsSchema={expectedCatalogSha256:sha,engineRevision:sha,branchName:id,transactionId:id};
const canonicalFrame={coordinateSystem:{const:"page-points-y-up"},pageNumber,width:{type:"number",exclusiveMinimum:0,maximum:1e6},height:{type:"number",exclusiveMinimum:0,maximum:1e6},rotation,cropBox:bounds};
export const drawingFrameSchema=object({...canonicalFrame,pageFingerprint:sha},Object.keys(canonicalFrame));
const region=object({expectedFrame:object(canonicalFrame),roi:bounds,maxEdge:{const:960},maxDpi:{const:600},pixelsPerPagePoint:{type:"number",exclusiveMinimum:0,maximum:4}},["expectedFrame","roi","maxEdge","maxDpi"]);
const file={fileId:id,sourceSha256:sha};
const source=object({...drawingPinsSchema,...file,organizationId:id,spaceId:id,projectId:id,resourceId:id,resourceType:{const:"upload-files"},sizeBytes:{type:"integer",minimum:1,maximum:32*1024*1024}});
const metadata=object({pageCount:pageNumber,pageNumber,width:coordinate,height:coordinate,rotation,pixelWidth:{type:"integer",minimum:1,maximum:12800},pixelHeight:{type:"integer",minimum:1,maximum:12800},coordinateFrame:drawingFrameSchema,
  index:object({recordCount:{type:"integer",minimum:0,maximum:1e6},textCount:{type:"integer",minimum:0,maximum:1e6},pathCount:{type:"integer",minimum:0,maximum:1e6},complete:{type:"boolean"},geometryComplete:{type:"boolean"},textComplete:{type:"boolean"},clippingComplete:{type:"boolean"}}),quantityEligible:{const:false}},["quantityEligible"]);
const artifact=object({artifactId:id,sha256:sha,sizeBytes:{type:"integer",minimum:0,maximum:6*1024*1024},mediaType:{enum:["image/png","application/json"]}});
export function drawingOperationInput(action:DrawingOperationAction) {
  const pins=drawingPinsSchema;
  if(action==="files")return object(pins,[]);
  if(action==="inspect")return object({...pins,...file});
  if(["page","region","index"].includes(action))return object({...pins,...file,pageNumber,rotation,idempotencyKey:{type:"string",minLength:1,maxLength:128},...(action==="region"?{region}:{})},[...Object.keys(pins),...Object.keys(file),"pageNumber","idempotencyKey",...(action==="region"?["region"]:[])]);
  const common={...pins,jobId:id};
  if(action==="cancel")return object({...common,expectedRevision:positive});
  if(action==="chunk")return object({...common,offset:{type:"integer",minimum:0,maximum:6*1024*1024},limit:{type:"integer",minimum:1,maximum:192*1024}},[...Object.keys(common),"offset"]);
  if(action==="query"||action==="text")return object({...common,expectedIndexSha256:sha,startOrdinal:{type:"integer",minimum:0,maximum:1e6},limit:{type:"integer",minimum:1,maximum:100},
    kinds:{type:"array",maxItems:5,items:{enum:["vector","text","image","clip","context"]}},text:{type:"string",minLength:1,maxLength:128}},[...Object.keys(common),"expectedIndexSha256",...(action==="text"?["text"]:[])]);
  return object(common);
}
const reference=object({provider:{const:"platform.drawing-documents.v1"},jobId:id,status:{enum:["queued","running","cancel_requested","canceled","completed","failed","interrupted"]},attempt:positive,createdAt:{type:"string",format:"date-time"},updatedAt:{type:"string",format:"date-time"}});
const job=object({job:reference,
  revision:positive,action:{enum:["page","region","index"]},source,metadata,artifact,engineStopConfirmed:{type:"boolean"}},["job","revision","action","source","engineStopConfirmed"]);
const record=object({kind:{enum:["vector","text","image","clip","context"]},id,ordinal:{type:"integer",minimum:0},bounds,layer:{type:"string",maxLength:512},contextIds:{type:"array",maxItems:4096,items:id},quantityEligible:{const:false},
  text:{type:"string",maxLength:32768},font:{type:"string",maxLength:512},fontSize:{type:"number"},pathId:id,shape:{enum:["line","bezier","rectangle","quadrilateral"]},points:{type:"array",minItems:2,maxItems:4,items:point},pixelWidth:positive,pixelHeight:positive,contextType:{enum:["clip","group"]}},["kind","id","ordinal","bounds","layer","contextIds","quantityEligible"]);
export function drawingOperationOutput(action:DrawingOperationAction) {
  if(action==="files")return object({...drawingPinsSchema,files:{type:"array",maxItems:100,items:object({fileId:id,fileName:{type:"string",maxLength:512},mimeType:{type:"string",maxLength:255},sizeBytes:{type:"integer",minimum:0},sha256:sha},["fileId","fileName","sizeBytes","sha256"])}});
  if(action==="inspect")return object({source,metadata,quantityEligible:{const:false}});
  if(action==="artifact"||action==="chunk")return object({...artifact.properties,source,metadata,...(action==="chunk"?{offset:{type:"integer",minimum:0},nextOffset:{type:"integer",minimum:0},eof:{type:"boolean"},contentBase64:{type:"string",maxLength:262144}}:{})});
  if(action==="query"||action==="text")return object({jobId:id,indexSha256:sha,source,coordinateFrame:drawingFrameSchema,records:{type:"array",maxItems:100,items:record},startOrdinal:{type:"integer",minimum:0},nextOrdinal:{type:["integer","null"],minimum:0},scanComplete:{type:"boolean"},scannedRecords:{type:"integer",minimum:0,maximum:4096},totalRecords:{type:"integer",minimum:0,maximum:1e6},
    coverage:object({indexComplete:{type:"boolean"},geometryComplete:{type:"boolean"},textComplete:{type:"boolean"},clippingComplete:{type:"boolean"},projection:{const:"native-record-fields.v1"},documentComplete:{const:false},quantityEligible:{const:false}}),quantityEligible:{const:false}});
  return job;
}
export {reference as drawingJobReferenceSchema,job as drawingJobSchema,source as drawingSourceSchema,metadata as drawingMetadataSchema};
