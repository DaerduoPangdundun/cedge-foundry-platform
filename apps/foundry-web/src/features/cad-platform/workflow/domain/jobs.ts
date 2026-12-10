import type {CadHistorySummary} from "./types";

import { type CadAnalysisRun, type CadBackgroundJob, type CadDrawing, type CadTaskDraft } from "./types";

import { record, records, text, unwrapToolResponse } from "./value";

import { cadDraftSupported, cadTaskInput } from "./tasks";

import { assertElectricalBomResult, candidateFromRow } from "./candidates";

import { cadColorGroups } from "./scenes";



export function cadDocumentBackgroundRequest(drawing:CadDrawing,draft:CadTaskDraft,idempotencyKey:string,pageNumber:number,rotation:number){

  if(drawing.sourceScope!=="project_file"||!drawing.fileId||!/^[a-f0-9]{64}$/u.test(drawing.sourceSha256??"")||draft.task!=="evidence"||draft.scope!=="document_page"||!Number.isSafeInteger(pageNumber)||pageNumber<1||pageNumber>500||![0,90,180,270].includes(rotation))throw new Error("A verified document page is required.");

  return {idempotencyKey,title:draft.outputName,sources:[{fileId:drawing.fileId,sha256:drawing.sourceSha256}],metadata:{applicationKind:"cad-document-page",drawing,draft,pageNumber,rotation},steps:[{id:"document",tool:"agent.inspect_drawing_document",input:{operation:"page",fileId:drawing.fileId,expectedSourceSha256:drawing.sourceSha256,pageNumber,rotation}}]};

}



export function cadRunFromDocumentPage(value:unknown,draft:CadTaskDraft,createdAt=new Date().toISOString()):CadAnalysisRun{

  const response=unwrapToolResponse(value),source=record(response.result.source),page=record(response.result.page),frame=record(page.coordinateFrame),sha=text(source.sourceSha256),fingerprint=text(page.pageFingerprint);

  const frameMatches=(other:Record<string,unknown>)=>["coordinateSystem","pageNumber","pageFingerprint","width","height","rotation"].every(key=>other[key]===frame[key])&&JSON.stringify(other.cropBox)===JSON.stringify(frame.cropBox);

  if(response.result.kind!=="drawing_document"||source.sourceScope!=="project_file"||!text(source.fileId)||!text(source.resourceId)||!/^[a-f0-9]{64}$/u.test(sha)||!/^[a-f0-9]{64}$/u.test(fingerprint)||frame.coordinateSystem!=="page-points-y-up"||frame.pageFingerprint!==fingerprint||!frameMatches(page)||!Number.isSafeInteger(page.pageNumber)||Number(page.pageNumber)<1||Number(page.pageNumber)>500||![0,90,180,270].includes(Number(frame.rotation))||![frame.width,frame.height].every(value=>typeof value==="number"&&Number.isFinite(value)&&value>0)||!Array.isArray(frame.cropBox)||frame.cropBox.length!==4||!frame.cropBox.every(value=>typeof value==="number"&&Number.isFinite(value))||draft.task!=="evidence"||draft.scope!=="document_page"||!records(response.result.artifacts).some(artifact=>artifact.kind==="drawing_document_page"&&artifact.sourceSha256===sha&&artifact.pageFingerprint===fingerprint&&frameMatches(record(artifact.coordinateFrame))&&/^[a-f0-9]{64}$/u.test(text(record(artifact.payload).sha256))))throw new Error("The document page does not share its verified source and coordinate frame.");

  const drawing:CadDrawing={id:`document-page:${sha}:${text(page.pageNumber)}:${fingerprint}`,name:text(source.fileName),sourceScope:"project_file",fileId:text(source.fileId),sourceResourceId:text(source.resourceId),sourceSha256:sha};

  const sourceRows=records(page.textEvidence).map(row=>({...row,entityId:text(row.id),annotationText:text(row.text),quantityEligible:false}));

  return {id:response.resultId,name:draft.outputName,createdAt,drawing,draft,inspection:response,response,rows:[],sourceRows,blocked:[],reviews:{},primaryResultId:response.resultId,analysisResultIds:[response.resultId],annotationResultIds:[],geometryResultIds:[],colorGroups:[],reviewDrawing:{schemaVersion:1,sourceSha256:sha,coordinateFrame:frame,current:{categories:[],marks:[]},versions:[]}};

}



export function cadBackgroundTaskRequest(drawing:CadDrawing,draft:CadTaskDraft,idempotencyKey:string){

  if(drawing.sourceScope!=="project_file"||!drawing.fileId||!drawing.sourceSha256)throw new Error("A verified project file is required for background CAD work.");

  const source={sourceScope:drawing.sourceScope,fileId:drawing.fileId},inspect={...source,operation:"inspect",analysisMode:"auto",componentReview:draft.task==="candidates",previewFirst:true,limit:20,...(draft.task!=="measurements"?{previewMode:"available_geometry"}:{})};

  return {idempotencyKey,title:draft.outputName,sources:[{fileId:drawing.fileId,sha256:drawing.sourceSha256}],metadata:{applicationKind:"cad-takeoff",drawing,draft},steps:[

    ...(draft.task==="candidates"?Array.from({length:3},(_,i)=>({id:`review-${i+1}`,tool:"agent.cad",input:{...source,operation:"inspect",analysisMode:"auto",componentReview:true,previewFirst:false,limit:20}})):[]),
    {id:"inspect",tool:"agent.cad",input:inspect,...(draft.task!=="measurements"?{fallbackInput:{...source,operation:"inspect",analysisMode:"auto",componentReview:draft.task==="candidates",previewFirst:false,limit:20}}:{})},

    {id:"analysis",tool:"agent.cad",input:{...source,...cadTaskInput(draft),previewFirst:false,limit:draft.scope==="electrical_parts_list"?100:20,offset:0,...(draft.task==="candidates"?{blockedLimit:20,blockedOffset:0}:{})}}

  ]};

}



export function cadBackgroundJob(value:unknown):CadBackgroundJob|null{

  const job=record(value),metadata=record(job.metadata),drawing=record(metadata.drawing),draft=record(metadata.draft);

  if(!["cad-takeoff","cad-document-page"].includes(text(metadata.applicationKind))||!text(job.jobId)||!["candidates","measurements","evidence"].includes(text(draft.task))

    ||!cadDraftSupported(draft as CadTaskDraft)||metadata.applicationKind==="cad-document-page"&&draft.scope!=="document_page"||metadata.applicationKind==="cad-takeoff"&&draft.scope==="document_page"||drawing.sourceScope!=="project_file"||!text(drawing.fileId)

    ||!/^[a-f0-9]{64}$/u.test(text(drawing.sourceSha256))||!["queued","running","completed","failed","canceled"].includes(text(job.status)))return null;

  return {...job,applicationKind:metadata.applicationKind,fileId:text(drawing.fileId),sourceSha256:text(drawing.sourceSha256),draft:draft as CadTaskDraft} as CadBackgroundJob;

}



export function cadRunFromBackgroundJob(value:unknown,groupLabel:string,blockedLabel:string):CadAnalysisRun{

  const opened=record(value),job=cadBackgroundJob(opened.job);if(!job||job.status!=="completed")throw new Error("The CAD task is not complete.");

  if(job.applicationKind==="cad-document-page"){

    const result=records(opened.results).find(result=>result.stepId==="document"),ref=job.resultRefs.find(ref=>ref.stepId==="document");

    if(!result||!ref||result.resultId!==ref.resultId||result.sha256!==ref.sha256)throw new Error("Document result references have changed.");

    const run=cadRunFromDocumentPage(result,job.draft,job.createdAt),frame=record(run.reviewDrawing?.coordinateFrame),metadata=record(record(opened.job).metadata);

    const page=record(record(result.result).page),originalRotation=page.originalRotation===undefined?0:page.originalRotation,requestedRotation=metadata.rotation;

    // The immutable page frame combines PDF /Rotate with the user's extra rotation.

    if(typeof originalRotation!=="number"||![0,90,180,270].includes(originalRotation)||typeof requestedRotation!=="number"||![0,90,180,270].includes(requestedRotation)

      ||run.drawing.fileId!==job.fileId||run.drawing.sourceSha256!==job.sourceSha256||frame.pageNumber!==metadata.pageNumber||frame.rotation!==(originalRotation+requestedRotation)%360)

      throw new Error("Document background result source changed.");

    return run;

  }

  const results=records(opened.results),inspection=unwrapToolResponse(results.find(result=>result.stepId==="inspect")),response=unwrapToolResponse(results.find(result=>result.stepId==="analysis"));

  if(job.draft.scope==="electrical_parts_list")assertElectricalBomResult(response.result);

  const drawing=record(response.result.drawing) as CadDrawing;

  const inspectedDrawing=record(inspection.result.drawing);

  if(drawing.fileId!==job.fileId||drawing.sourceSha256!==job.sourceSha256||inspectedDrawing.fileId!==job.fileId||inspectedDrawing.sourceSha256!==job.sourceSha256)throw new Error("Background results do not share the original drawing source.");

  for(const result of results){const ref=job.resultRefs.find(ref=>ref.stepId===result.stepId);if(!ref||ref.resultId!==result.resultId||ref.sha256!==result.sha256)throw new Error("Background result references have changed.");}

  const complete=records(inspection.result.artifacts).some(artifact=>artifact.kind==="cad_scene"&&artifact.complete===true&&artifact.drawingSourceSha256===job.sourceSha256);

  if(job.draft.task==="measurements"&&!complete)throw new Error("Measurement tasks require a complete drawing preview.");

  const sourceRows=records(job.draft.task==="candidates"?response.result.lines:response.result.rows),rows=job.draft.task==="evidence"?[]:sourceRows.flatMap(row=>{const item=candidateFromRow(row,response.result);return item?[item]:[];});

  return {id:response.resultId,name:job.draft.outputName,createdAt:job.createdAt,drawing,draft:job.draft,inspection,response,sourceRows,rows,blocked:records(response.result.blocked),reviews:{},selectedCandidateId:rows[0]?.id,

    primaryResultId:response.resultId,analysisResultIds:[response.resultId],annotationResultIds:[response.resultId],geometryResultIds:[],colorGroups:job.draft.task==="evidence"?[]:cadColorGroups(sourceRows,groupLabel,blockedLabel),sourceFragments:!complete};

}



function cadBackgroundResultId(job:CadBackgroundJob){const step=job.applicationKind==="cad-document-page"?"document":"analysis";return job.resultRefs.find(ref=>ref.stepId===step)?.resultId;}

/** A completed server job remains reachable until its result has a saved task. */

export function cadUnstoredBackgroundJobs(jobs:CadBackgroundJob[],savedTaskIds:ReadonlySet<string>):CadBackgroundJob[]{

  return jobs.filter(job=>{

    if(job.status!=="completed")return true;

    const resultId=cadBackgroundResultId(job);

    return !resultId||!savedTaskIds.has(resultId);

  });

}

/** Prefer the named job to a legacy tool row for the same result; retain saved tasks. */

export function cadHistoryWithoutDuplicateJobResults(history:CadHistorySummary[],jobs:CadBackgroundJob[]):CadHistorySummary[]{

  const ids=new Set(jobs.filter(job=>job.status==="completed").map(cadBackgroundResultId).filter(Boolean));

  return history.filter(task=>task.origin!=="legacy_tool_result"||!ids.has(task.primaryResultId));

}

