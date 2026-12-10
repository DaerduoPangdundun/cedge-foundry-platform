import {z} from "zod";
import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformCoreToolRunOptions} from "./platform_core_runtime_tool_types.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {agentIdFromAgentInput,agentRuntimeFiltersFromAgentInput,projectAccessFromAgentInput,recordValue,toolCall} from "./platform_core_runtime_tool_helpers.js";
import {pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {parseDrawingDocumentRevisionRequest} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {openAuthorizedDrawingDocumentStoredRevisionIndex,type AuthorizedDrawingDocumentStoredRevisionIndex,type DrawingDocumentRevisionDependencies} from "./platform_core_runtime_drawing_document_revision_access.js";
import {compareDrawingDocumentIndices} from "./platform_core_runtime_drawing_document_revision_engine.js";
import {DrawingDocumentCapacityError,DrawingDocumentBusyError} from "./platform_core_runtime_drawing_document_worker.js";

/** Root dispatch must retain the shared PDF admission boundary and BOTH-source retrieval checks. */
export async function createDrawingDocumentRevisionToolRun(input:unknown,dependencies:DrawingDocumentRevisionDependencies,options:PlatformCoreToolRunOptions={}):Promise<PlatformToolRun> {
 const completed=(result:Record<string,unknown>,summary:string):PlatformToolRun=>({tool:TOOL,call:toolCall(TOOL,input,summary),result});
 try{
  options.signal?.throwIfAborted();const request=parseDrawingDocumentRevisionRequest(recordValue(input)),access=projectAccessFromAgentInput(input);
  const agentId=agentIdFromAgentInput(input),runtimeFilters=agentRuntimeFiltersFromAgentInput(input);
  const ownedInput=Object.freeze({...recordValue(input),...request,...runtimeFilters,agentId});
  const primaryReference={sourceResourceId:request.sourceResourceId,fileId:request.fileId,expectedSourceSha256:request.expectedSourceSha256,
   pageNumber:request.pageNumber,indexResultId:request.indexResultId,indexResultSha256:request.indexResultSha256};
  const owner=dependencies,projectsPort=owner.projects,locatePort=owner.locateFile,resultPort=owner.getResult,sourceStore=owner.blobStore,streamPort=sourceStore.stream;
  const projects=projectsPort?.call(owner),namespace=owner.blobNamespace??process.env.PLATFORM_PRESET_ID??"foundry-platform";
  const denied=async():Promise<never>=>{throw new Error("Native comparison cannot read source bytes or mutate index storage.");};
  const captured:DrawingDocumentRevisionDependencies={projects:()=>projects!,locateFile:locatePort.bind(owner),blobNamespace:namespace,
   blobStore:Object.freeze({read:denied,write:denied,delete:denied,list:denied,stream:streamPort.bind(sourceStore)}),...(resultPort?{getResult:resultPort.bind(owner)}:{})};
  let primary:AuthorizedDrawingDocumentStoredRevisionIndex|undefined,secondary:AuthorizedDrawingDocumentStoredRevisionIndex|undefined;
  const closeReaders=async()=>{const closed=await Promise.allSettled([primary,secondary].filter((index):index is AuthorizedDrawingDocumentStoredRevisionIndex=>index!==undefined).map(index=>index.close()));
   const errors=closed.filter((r):r is PromiseRejectedResult=>r.status==="rejected").map(r=>r.reason);if(errors.length)throw new AggregateError(errors,"The native comparison readers did not close cleanly.");};
  try {
  primary=await openAuthorizedDrawingDocumentStoredRevisionIndex(ownedInput,primaryReference,captured,options.signal);
  secondary=await openAuthorizedDrawingDocumentStoredRevisionIndex(ownedInput,request.comparison.secondary,captured,options.signal);
  const first=primary,second=secondary;
  const revalidateSources=async()=>{await first.revalidate();await second.revalidate();};
  const bindingSha256=pdfIndexSha(JSON.stringify({organizationId:access.organizationId,spaceId:access.spaceId,actor:access.actor,agentId,...runtimeFilters}));
  const comparison=await compareDrawingDocumentIndices({store:captured.blobStore,primary,secondary,comparison:request.comparison,bindingSha256,revalidateSources,signal:options.signal});
  await closeReaders();
  await revalidateSources();
  options.signal?.throwIfAborted();
  return completed({ok:true,kind:"drawing_document",operation:"compare",projectId:primary.source.projectId,
   source:primary.source,secondarySource:secondary.source,comparison,artifacts:[],quantityEligible:false,requiresHumanReview:true,engineeringChangeProven:false,
   semanticExtraction:{available:false,status:"requires_human_review"},
   guidance:"Both independently sealed sources remain current and authorized. These are bounded native geometry/text/style comparison candidates using explicit manual sheet/alignment selection; confirmation is not engineering approval. Continue the bound cursor. Unpaired or image-pixel evidence remains unverified; no quantities or costs are inferred."},
   `Compared two authorized native PDF indices; returned ${comparison.records.length} of ${comparison.summary.rowCount} review candidates.`);
  } finally {await closeReaders();}
 }catch(error){if(options.signal?.aborted)throw error;
  return completed({ok:false,kind:"drawing_document",operation:"compare",error:error instanceof z.ZodError?"The native PDF revision request is invalid.":error instanceof Error?error.message:"PDF native revision comparison failed.",
   ...(error instanceof DrawingDocumentCapacityError?{capabilityStatus:error.code}:{}),...(error instanceof DrawingDocumentBusyError?{retryable:true,retryAfterMs:error.retryAfterMs}:{}),
   artifacts:[],quantityEligible:false,requiresHumanReview:true,engineeringChangeProven:false},"Project PDF native revision comparison failed.");
 }
}
