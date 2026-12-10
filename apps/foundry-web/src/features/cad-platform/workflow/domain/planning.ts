import { type CadDrawing, type CadTask, type CadTaskDraft, type CadTaskPlan, type CadTaskPlanChoice, type CadTaskScope } from "./types";
import { cadBackgroundTaskRequest, cadDocumentBackgroundRequest } from "./jobs";
import { taskScopes } from "./tasks";
import { record, records, text } from "./value";
import {readCadTaskPlanIntent,readCadTaskPlanIntentReview,type CadTaskPlanIntent} from './planningIntent';

export function canonicalPlanValue(value:unknown):string{
  const sort=(item:unknown):unknown=>Array.isArray(item)?item.map(sort):item&&typeof item==="object"?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,sort(value)])):item;
  return JSON.stringify(sort(value));
}

export function cadTaskPlanChoices(drawing:CadDrawing,draft:CadTaskDraft,label:(task:CadTask,scope:CadTaskScope)=>{title:string;description:string},page?:{pageNumber:number;rotation:number}):CadTaskPlanChoice[]{
  if(page){const description=label("evidence","document_page"),value={...draft,task:"evidence" as const,scope:"document_page" as const};return [{id:"document-page",...description,draft:value,request:cadDocumentBackgroundRequest(drawing,value,"00000000-0000-4000-8000-000000000000",page.pageNumber,page.rotation)}];}
  // Electrical source lists are an explicitly selected task, never added to a geometric proposal.
  return (["candidates","measurements","evidence"] as CadTask[]).flatMap(task=>taskScopes(task).filter(scope=>draft.scope==="electrical_parts_list"?task==="candidates"&&scope==="electrical_parts_list":scope!=="electrical_parts_list").map(scope=>{const value:CadTaskDraft={...draft,task,scope,layer:task==="candidates"?"":draft.layer,textFilter:task==="evidence"&&(scope==="text"||scope==="annotations")?draft.textFilter:""};return {id:`${task}-${scope}`,...label(task,scope),draft:value,request:cadBackgroundTaskRequest(drawing,value,"00000000-0000-4000-8000-000000000000")};}));
}

export function cadTaskPlanRequest(choices:CadTaskPlanChoice[],modelId:string,instructions:string,intent?:CadTaskPlanIntent){
  if(!choices.length||choices.length>16||!modelId||!instructions.trim()||instructions.trim().length>4000)throw new Error("A bounded task planning request is required.");
  const sources=choices[0]!.request.sources;
  if(choices.some(choice=>canonicalPlanValue(choice.request.sources)!==canonicalPlanValue(sources)))throw new Error("Task planning choices must share one verified source scope.");
  const candidates=choices.map(choice=>({id:choice.id,title:choice.title.slice(0,120),description:choice.description.slice(0,600),steps:choice.request.steps})),request={modelId,instructions:instructions.trim(),sources,candidates,...(intent?{intent:readCadTaskPlanIntent(intent,candidates)}:{})};
  if(intent&&new TextEncoder().encode(JSON.stringify(request)).byteLength>16*1024)throw new Error('The explicitly reviewed planning request exceeds its supported budget.');return request;
}

export function cadTaskPlanContext(choices:CadTaskPlanChoice[],modelId:string,instructions:string,intent?:CadTaskPlanIntent){return canonicalPlanValue({request:cadTaskPlanRequest(choices,modelId,instructions,intent),drafts:choices.map(choice=>choice.draft),...(intent?{declaredIntent:intent}:{})});}

function readPlan(value:unknown,choices:CadTaskPlanChoice[],modelId:string,request:ReturnType<typeof cadTaskPlanRequest>,contextFingerprint:string):CadTaskPlan{
  const sealed=record(value),result=record(sealed.result),ids=Array.isArray(result.selectedCandidateIds)?result.selectedCandidateIds:[],returned=records(result.candidates);
  if(!text(sealed.resultId)||!/^[a-f0-9]{64}$/u.test(text(sealed.sha256))||result.ok!==true||result.kind!=="readonly_task_plan"||result.status!=="proposal"||result.executed!==false||result.instructionsExecuted!==false||record(result.model).id!==modelId||!Array.isArray(result.selectedCandidateIds)||ids.length>8||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=="string"||!choices.some(choice=>choice.id===id))||returned.length!==ids.length||!text(result.summary)||!Array.isArray(result.uncoveredInstructions)||result.uncoveredInstructions.some(item=>typeof item!=="string"))throw new Error("The sealed model task proposal is invalid.");
  for(const source of request.sources)if(!records(result.sources).some(actual=>actual.fileId===source.fileId&&actual.sha256===source.sha256))throw new Error("The proposal source SHA256 changed.");
  for(const [index,id]of ids.entries()){const original=request.candidates.find(choice=>choice.id===id)!;if(canonicalPlanValue(returned[index])!==canonicalPlanValue(original))throw new Error("The model task proposal altered a verified candidate.");}
  return {resultId:text(sealed.resultId),resultSha256:text(sealed.sha256),summary:text(result.summary),uncoveredInstructions:result.uncoveredInstructions as string[],selectedIds:ids as string[],choices,contextFingerprint,modelId};
}
export function readCadTaskPlan(value:unknown,choices:CadTaskPlanChoice[],modelId:string,instructions:string):CadTaskPlan{if(record(record(value).result).intentReview!==undefined)throw new Error('A legacy proposal cannot acquire an undeclared intent review.');return readPlan(value,choices,modelId,cadTaskPlanRequest(choices,modelId,instructions),cadTaskPlanContext(choices,modelId,instructions));}
export async function readCadReviewedTaskPlan(value:unknown,choices:CadTaskPlanChoice[],modelId:string,instructions:string,intent?:CadTaskPlanIntent):Promise<CadTaskPlan>{
 if(!intent)return readCadTaskPlan(value,choices,modelId,instructions);const request=cadTaskPlanRequest(choices,modelId,instructions,intent),plan=readPlan(value,choices,modelId,request,cadTaskPlanContext(choices,modelId,instructions,intent)),result=record(record(value).result);
 if(typeof result.summary!=='string'||!result.summary.trim()||result.summary.length>800||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(plan.resultId))throw new Error('The explicitly reviewed model proposal identity or summary is invalid.');
 if(!Array.isArray(result.sources)||result.sources.length!==request.sources.length||new Set(records(result.sources).map(s=>s.fileId)).size!==request.sources.length)throw new Error('The explicit proposal source set changed.');
 const intentReview=await readCadTaskPlanIntentReview(result,{intent:request.intent!,candidates:request.candidates});return{...plan,intent:request.intent!,intentReview};
}

export function visibleCadReviewMarks(document:unknown):Array<{id:string;label:string;category:string;tags:string[]}>{
  const current=record(record(document).current),categories=records(current.categories);
  return records(current.marks).flatMap(mark=>{const category=categories.find(item=>item.id===mark.categoryId);if(!text(mark.id)||category?.hidden===true)return[];return [{id:text(mark.id),label:text(mark.text)||text(category?.name)||text(mark.kind),category:text(category?.name),tags:Array.isArray(mark.tags)?mark.tags.filter((item):item is string=>typeof item==="string"):[]}];});
}
