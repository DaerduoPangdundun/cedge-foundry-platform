import type {LlmToolDefinition} from "#agent";
import type {ToolRunResponse} from "#shared";
import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";
import {recordArrayForModel,selectedRecordFields} from "../../agents/models/platform_agent_tool_result_model_support.js";

const targets=["drawingQuery","expectedSourceSha256","limit","offset","expectedSnapshotId"];
const pages=["deliveryScope","blockedOffset","blockedLimit"];
const filters=["layer","entityType","containerName","containerType","layoutName","layoutKind","viewportNumber","isOn","isClipped","handle","entityIds","definitionName","quantityScope","calculation","sourceUnitCode","normalizedUnit","specKind","annotationText","annotationHandle","annotationEntityId","textContains","targetEntityType","evidenceId"];
const geometrySources=["all_supported","spec_segments","radial_geometry_candidates","takeoff_summary"];
const documentOperations=["inspect","page","metadata","index","query","search","search_matches","analyze"];
const CAD_ONLY_SESSION=Symbol("agent.verifiedCadOnlySession");
export function markCadOnlySession<T extends object>(request:T):T {Object.defineProperty(request,CAD_ONLY_SESSION,{value:true,enumerable:true});return request;}
export function isCadOnlySession(request:unknown):boolean {return Boolean(request&&typeof request==="object"&&(request as {[CAD_ONLY_SESSION]?:boolean})[CAD_ONLY_SESSION]);}
const surfaces=[
 {name:"cad_read_source_bom",operation:"boq_candidates",source:"electrical_parts_list",fields:pages,
  description:"Read an authored source BOM/parts-list table: item reference, source quantity, description, manufacturer and part number. Never use drawing frames, INSERT counts or geometric candidates as BOM rows. Missing table or fields stay missing.",kind:"source_bom"},
 {name:"cad_read_electrical_info",operation:"boq_candidates",source:"electrical_review",fields:pages,
  description:"Read electrical engineering information. Select view: components for schematic tags/handles and technical properties; terminals for pin/terminal fields and same-row device tag; circuits for authored schedule rows and breaker strings; drawing_context for cabinet outline/view labels, mounting-hole notes and unit evidence. Not geometry counts. Keep placeholders and unknown quantities.",kind:"electrical_info"},
 {name:"cad_geometry_takeoff",operation:"boq_candidates",source:"all_supported",fields:[...pages,...filters,"candidateSource","candidateLabel","quantityUnit","minQuantity","maxQuantity","minQuantityInclusive","maxQuantityInclusive","metricKind"],
  description:"Ordinary geometric takeoff or measurement. Select action=candidates for takeoff rows, action=measure with metricKind for lengths/areas/counts. Geometry references are NOT authored BOM rows, terminal properties or electrical device quantities.",kind:"geometry"},
 {name:"cad_read_drawing",operation:"inspect",fields:["table","fieldNames",...filters],description:"Read only the current drawing by its exact name in drawingQuery. Inspect includes available electrical/BOM facts; query reads missing source evidence. If no drawing is selected, request an upload or selection.",kind:"drawing"}
] as const;

export function isCadModelSurface(name:string):boolean {return surfaces.some(surface=>surface.name===name);}

/** Load additional reading views from observed native schema, never prompt keywords. */
export function cadModelSurfacesForEvidence(definitions:LlmToolDefinition[],calls:Array<{name:string;ok?:boolean;resultPreview?:unknown}>):LlmToolDefinition[]{
 if(!definitions.some(d=>d.function.name==="cad_read_drawing"))return definitions;
 const results=calls.filter(call=>call.name==="agent.cad"&&call.ok!==false).map(call=>recordValue(call.resultPreview));
 const reads=results.filter(result=>result.operation==="inspect"||result.operation==="boq_candidates");
 let allowed:Set<string>;
 if(!reads.length)return definitions.filter(d=>d.function.name==='cad_read_drawing').map(d=>{
  const parameters=d.function.parameters!,properties=recordValue(parameters.properties);
  return {...d,function:{...d.function,parameters:{...parameters,properties:{...properties,
   action:{...recordValue(properties.action),enum:['inspect']}}}}};
 });
 else {
  const schemas=reads.flatMap(result=>[result.schema,recordValue(result.sourceElectricalReview).schema,recordValue(result.sourcePartsList).schema]);
  const table=schemas.some(schema=>schema==="eplan-source-parts-list-draft-v1"||schema==="cad-text-source-parts-list-draft-v1");
  const electrical=schemas.some(schema=>typeof schema==="string"&&schema.startsWith("cad-electrical-"));
  if(!table&&!electrical)return definitions;
  allowed=new Set(["cad_read_drawing",...(table?["cad_read_source_bom"]:[]),...(electrical?["cad_read_electrical_info"]:[])]);
 }
 return definitions.filter(d=>allowed.has(d.function.name));
}

/** Stable task contracts. No user text, keywords, filenames or language determine the offered modes. */
export function cadModelSurfaceDefinitions(schema:Record<string,unknown>,used:Set<string>):LlmToolDefinition[]|null {
  const original=schema.properties as Record<string,Record<string,unknown>>|undefined;
  if(!original?.operation||!original.candidateSource)return null;
  return surfaces.map(surface=>{
    if(used.has(surface.name))throw Error("CAD model surface name conflicts with another configured tool");used.add(surface.name);
    const fields=[...targets,...surface.fields];
    const properties=Object.fromEntries(fields.filter(name=>original[name]).map(name=>{
      const {description:_description,...value}=original[name]!;
      if(name==="candidateSource")value.enum=geometrySources;
      return [name,value];
    }));
    if(properties.drawingQuery)properties.drawingQuery={...properties.drawingQuery,description:"Exact authorized drawing filename/path; use the current upload when supplied. Do not invent an ID."};
    if(properties.limit)properties.limit={...properties.limit,description:"Requested source-row sample size; preserve the user's limit."};
    if(properties.fieldNames)properties.fieldNames={...properties.fieldNames,description:"Source columns to read. Text queries default to handle, plainText, insertX, insertY, layer and containerName to retain labels and position without bulky style metadata. Request additional fields only when needed."};
    const required=["drawingQuery"];
    if(surface.kind==="electrical_info"){
      properties.view={type:"string",enum:["components","terminals","circuits","drawing_context"],description:"Required engineering evidence view."};required.push("view");
    }
    if(surface.kind==="geometry"){
      properties.action={type:"string",enum:["candidates","measure"],description:"Required geometric task; measure also requires metricKind."};required.push("action");
    }
    if(surface.kind==="drawing"){
      properties.action={type:"string",enum:["inspect","query"],description:"Required native data operation; query also requires table."};required.push("action");
    }
    return {type:"function",function:{name:surface.name,description:surface.description+" Retain original values, source identity and page cursors; unknown fields remain unknown.",
      parameters:{type:"object",additionalProperties:false,required,properties}}};
  });
}

/** The model chooses the named capability; the server binds its immutable native operation. */
export function cadModelSurfaceArguments(name:string,args:Record<string,unknown>):Record<string,unknown> {
  if(name==="pdf_read_drawing"){
    if(!documentOperations.includes(String(args.operation)))throw Error("Choose an explicit PDF reading operation");
    return args;
  }
  const surface=surfaces.find(surface=>surface.name===name);if(!surface)return args;
  // Storage location is resolved from server-verified uploads, not guessed by
  // the model. Ignore a stale provider argument from an older tool schema.
  const {view:_view,action:_action,sourceScope:_sourceScope,...native}=args;
  const result={...native,operation:String(surface.operation),previewFirst:false};
  if(surface.kind==="electrical_info"){
    if(!["components","terminals","circuits","drawing_context"].includes(String(args.view)))throw Error("Choose an explicit engineering evidence view");
    return {...result,candidateSource:args.view==="terminals"?"electrical_connection_points":"electrical_review"};
  }
  if(surface.kind==="drawing"){
    if(args.action==="list"&&![args.drawingQuery,args.drawingId,args.fileId].some(value=>typeof value==="string"&&value.trim()))
      throw Error("Select or upload the current drawing; the project directory is excluded from this conversation.");
    if(!["inspect","query","list"].includes(String(args.action)))throw Error("Choose an explicit drawing data action");
    if(args.action==="query"&&!args.table)throw Error("Source query requires a table");
    const selectedSource=[args.drawingQuery,args.drawingId,args.fileId].some(value=>typeof value==="string"&&value.trim());
    if(selectedSource&&(args.action==="list"||args.action==="query"&&args.table==="drawings")){
      const {table:_table,...selected}=result as Record<string,unknown>;
      return {...selected,operation:"inspect"};
    }
    return {...result,
      ...(args.action==="query"&&args.table==="texts"&&args.fieldNames===undefined
        ?{fieldNames:["handle","plainText","insertX","insertY","layer","containerName"]}:{}),
      operation:args.action==="query"?"query_evidence":args.action==="list"?"list_drawings":"inspect"};
  }
  if(surface.kind==="geometry"&&args.action!=="candidates"&&args.action!=="measure")throw Error("Choose an explicit geometric action");
  if(surface.kind==="geometry"&&args.action==="measure"){
    if(!args.metricKind)throw Error("Geometric measurement requires metricKind");
    return {...result,operation:"measure"};
  }
  if("source" in surface){
    const requested=surface.kind==="geometry"?args.candidateSource:undefined;
    if(requested!==undefined&&!geometrySources.includes(String(requested)))throw Error("Invalid geometric candidate family");
    return {...result,candidateSource:requested??surface.source};
  }
  return result;
}

/** Wrong native data families cannot be promoted into the selected task's answer. */
export function cadModelSurfaceResult(name:string,result:ToolRunResponse,args:Record<string,unknown>={}):ToolRunResponse {
  const surface=surfaces.find(surface=>surface.name===name);if(!surface||!result.ok)return result;
  const value=result.resultPreview as Record<string,unknown>|undefined,schema=String(value?.schema??"");
  const valid=surface.kind==="source_bom"?["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"].includes(schema)
    :surface.kind==="electrical_info"?args.view==="terminals"?schema==="cad-electrical-terminal-fields-review-v1"
      :args.view==="circuits"?schema==="cad-electrical-panel-schedule-review-v1"
      :schema.startsWith("cad-electrical-")||["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"].includes(schema)
    :surface.kind==="geometry"?schema.startsWith("cad-boq-")||value?.operation==="measure"
    :["inspect","query_evidence","list_drawings"].includes(String(value?.operation));
  if(valid&&surface.kind==="drawing"&&value?.operation==="inspect")return drawingContentOverview(result);
  if(valid&&surface.kind==='drawing'&&value?.operation==='query_evidence'&&value?.table==='texts'
    &&Array.isArray(args.fieldNames)&&args.fieldNames.length===0){
    // Empty selection preserves the original native snapshot on continuation.
    // The reader view still defers style/audit columns in the sealed result.
    const fields=['handle','plainText','insertX','insertY','layer','containerName'];
    return {...result,resultPreview:{...value,rows:recordArrayForModel(value.rows).map(row=>selectedRecordFields(row,fields)),
      nativeTextExtraFieldsDeferred:true,nativeTextExtraFieldsResultPath:'rows'}};
  }
  if(valid&&surface.kind==="drawing"&&(value?.operation==="list_drawings"||value?.operation==="query_evidence"&&value?.table==="drawings")){
    const limitation="File metadata only: no drawing text was read. Select and read a drawing before answering about its labels, notes, dimensions or their absence.";
    return {...result,resultPreview:{...value,drawingContentRead:false,readScope:"file_metadata_only",instruction:limitation},
      ...(result.toolCall?{toolCall:{...result.toolCall,resultSummary:result.toolCall.resultSummary+" "+limitation}}:{})};
  }
  if(valid)return result;
  const error=`CAD source type mismatch: ${surface.kind} received ${schema||String(value?.operation??"unknown")}. Do not answer this task using that data; report that the requested source evidence was not returned.`;
  return {...result,ok:false,error,...(result.toolCall?{toolCall:{...result.toolCall,resultSummary:error}}:{}),
    resultPreview:{ok:false,kind:"cad_source_contract_error",expectedDataKind:surface.kind,receivedSchema:schema,error}};
}

/** The drawing reader returns usable content; detailed geometry remains at the sealed result. */
function drawingContentOverview(result:ToolRunResponse):ToolRunResponse {
  const value=recordValue(result.resultPreview);
  const electrical=recordValue(value.sourceElectricalReview),repeated=new Set<string>();
  if(electrical.status==="read"&&electrical.sourceTableReadComplete===true){
    const witnesses=[...recordArrayForModel(electrical.lines).flatMap(row=>recordArrayForModel(row.references)),...recordArrayForModel(electrical.blocked)];
    for(const row of witnesses)for(const field of Object.values(recordValue(row.fieldEvidence))){
      const raw=recordValue(field).rawValue;if(typeof raw==="string"&&raw.trim())repeated.add(raw.trim());
    }
  }
  const profile=recordArrayForModel(value.semanticProfile).map((row,index)=>({
    ...selectedRecordFields(row,["drawingId","drawingSourceSha256","textEntityCount","uniqueAnnotationCount"]),
    coverage:selectedRecordFields(row.coverage,["scope","entitiesComplete","annotations","blockNames","layers","entityTypes"]),
    annotationVocabulary:recordArrayForModel(row.annotationVocabulary).filter(item=>!repeated.has(String(item.text??"").trim())),
    ...(repeated.size?{repeatedBusinessAnnotationsDeferred:true,fullAnnotationsResultPath:`semanticProfile[${index}].annotationVocabulary`}:{})
  }));
  const unit=selectedRecordFields(value.unitEvidence,["declaredUnitsCode","declaredUnit","declaredScaleToMeters",
    "resolvedScaleToMeters","resolvedUnitSource","conflictDetected","resolutionStatus","lengthNormalizationAvailable","engineeringScaleVerification"]);
  return {...result,resultPreview:{
    ...selectedRecordFields(value,["ok","kind","operation","projectId","inspectionComplete","measurementContract","requiresHumanReview","interpretationStatus","sourcePartsList","sourceElectricalReview","sourceNativeText"]),
    drawing:selectedRecordFields(value.drawing,["name"]),
    drawingProfile:recordArrayForModel(value.drawingProfile).map(row=>selectedRecordFields(row,[
      "fileName","format","unitsCode","unitSource","declaredScaleToMeters",
      "inferredScaleToMeters","unitConflictDetected","unitConflictReason"])),
    semanticProfile:profile,unitEvidence:unit,
    decisionBoundary:selectedRecordFields(value.decisionBoundary,["restrictionScope","forbiddenConclusions","instruction"]),
    deferredEvidence:"Detailed geometry, topology, layers and measurement inventories remain in the sealed result. This view reads returned native text and source-unit metadata; it does not establish whole-drawing text coverage or approved quantities."
  }};
}

export function cadModelSurfaceArgumentError(name:string,args:Record<string,unknown>):string|undefined {
  try{cadModelSurfaceArguments(name,args);return undefined;}catch(error){return error instanceof Error?error.message:String(error);}
}

/** Reading surface only; calibration, visual comparison and OCR stay with their dedicated application UI. */
export function cadDocumentReadDefinition(schema:Record<string,unknown>,used:Set<string>):LlmToolDefinition|null {
  const original=schema.properties as Record<string,Record<string,unknown>>|undefined;
  if(!original?.fileId||!original.expectedSourceSha256)return null;
  const name="pdf_read_drawing";if(used.has(name))throw Error("PDF reading surface name conflict");used.add(name);
  const fields=["operation","sourceResourceId","fileId","expectedSourceSha256","pageNumber","rotation","pageStart","pageLimit","indexResultId","indexResultSha256","expectedPageFingerprint","kinds","bounds","layer","text","limit","searchMode","scanRecords","cursor","gridColumns","gridRows"];
  const properties=Object.fromEntries(fields.filter(key=>original[key]).map(key=>{const {description:_description,...value}=original[key]!;return [key,value];}));
  properties.operation={...properties.operation,enum:documentOperations};
  return {type:"function",function:{name,description:"Read an authorized source PDF drawing: inspect metadata/pages, read a page, build a sealed native index, or query/search its original text and geometry evidence. Preserve raw file SHA and page/index identity. Query/search need the corresponding sealed index. No engineering quantities or visual/OCR assumptions.",
    parameters:{type:"object",additionalProperties:false,required:["operation","fileId","expectedSourceSha256"],properties}}};
}
