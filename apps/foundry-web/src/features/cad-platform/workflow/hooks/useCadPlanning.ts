import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { electricalBomCopy } from "../copy";
import {useEffect,useRef,useState,type SetStateAction} from 'react';
import { cadBackgroundJob } from "../domain/jobs";
import { cadTaskPlanChoices, cadTaskPlanContext, cadTaskPlanRequest, readCadReviewedTaskPlan,canonicalPlanValue } from "../domain/planning";
import {readCadTaskPlanIntent,type CadTaskPlanIntent} from '../domain/planningIntent';
import type {CadTaskPlanChoice} from '../domain/types';
import { record } from "../domain/value";

import { previewId } from "../domain/workspace";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadPresentation } from './useCadPresentation';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "locale" | "planInputs" | "planningModel" | "draft" | "documentOpen" | "documentFile" | "selectedDrawing" | "workCopy" | "documentPage" | "taskLabel" | "copy" | "documentRotation" | "busy" | "setBusy" | "setPlanningFailed" | "setTaskPlan" | "setPlannedIds" | "taskPlan" | "plannedIds" | "setJobs" | "setTaskOpen" | "setDocumentOpen" | "setJobsFailed" | "setDrawer" | "setScreen"> & Pick<ReturnType<typeof useCadPresentation>, "displayScope">;

const newIntent=():CadTaskPlanIntent=>({schemaVersion:'readonly-task-intent.v1',goals:[{id:'goal-1',text:'',candidateIds:[]}],constraints:[],excludedSteps:[]});
export function useCadPlanning(input: Input) {
  const {clearPreviewViewport,enqueueTask,openApplicationResult,runTool}=useCadNativeSdk();

 const { planInputs, planningModel, draft, documentOpen, documentFile, selectedDrawing, workCopy, documentPage, taskLabel, displayScope, copy, documentRotation, busy, setBusy, setPlanningFailed, setTaskPlan, setPlannedIds, taskPlan, plannedIds, setJobs, setTaskOpen, setDocumentOpen, setJobsFailed, setDrawer, setScreen } = input;
 const [planningIntentEnabled,setIntentEnabled]=useState(false),[planningIntent,setIntent]=useState<CadTaskPlanIntent>(newIntent),[reviewedKey,setReviewedKey]=useState(''),serial=useRef(1),epoch=useRef(0),flight=useRef<number|null>(null),mounted=useRef(false),current=useRef(''),reviewed=useRef('');
 function planningChoices(){const drawing=documentOpen&&documentFile?{id:documentFile.fileId,name:documentFile.name,fileId:documentFile.fileId,sourceScope:"project_file" as const,sourceResourceId:documentFile.resourceId,sourceSha256:documentFile.sha256}:selectedDrawing;if(!drawing?.fileId||!drawing.sourceSha256||drawing.sourceScope!=="project_file")return[];return cadTaskPlanChoices(drawing,draft,(task,scope)=>({title:scope==="document_page"?`${workCopy.pdfPages} · ${workCopy.page} ${documentPage}`:`${taskLabel(task)} · ${displayScope(scope)}`,description:scope==="electrical_parts_list"?electricalBomCopy(input.locale).boundary:scope==="document_page"?workCopy.documentOnly:task==="evidence"?copy.evidenceBoundary:task==="measurements"?copy.measurementBoundary:copy.resultBoundary}),documentOpen?{pageNumber:documentPage,rotation:documentRotation}:undefined);}
 let planningOptions:CadTaskPlanChoice[]=[],planningReviewedIntent:CadTaskPlanIntent|null=null;
 try{planningOptions=planningChoices();if(planningIntentEnabled)planningReviewedIntent=readCadTaskPlanIntent(planningIntent,planningOptions.map(c=>({id:c.id,steps:c.request.steps})));planInputs.current=planningOptions.length&&planningModel&&draft.reviewNote.trim()?cadTaskPlanContext(planningOptions,planningModel,draft.reviewNote,planningIntentEnabled?planningIntent:undefined):'';}catch{planInputs.current='';}
 const leaseKey=canonicalPlanValue({context:planInputs.current,enabled:planningIntentEnabled,declaredIntent:planningIntent,model:planningModel,source:documentOpen?documentFile:selectedDrawing,page:documentPage,rotation:documentRotation,draft}),planningIntentReviewed=planningIntentEnabled&&reviewedKey===leaseKey,planningIntentValid=!!planInputs.current&&!!planningReviewedIntent;
 const planningExclusionConflicts=planningOptions.flatMap(c=>c.request.steps.flatMap(step=>[step.input,...('fallbackInput' in step&&step.fallbackInput?[step.fallbackInput]:[])].flatMap(value=>planningIntent.excludedSteps.some(e=>e.tool===step.tool&&(e.operation===undefined||e.operation===record(value).operation))?[`${c.id} / ${step.id} / ${step.tool}${typeof record(value).operation==='string'?` / ${String(record(value).operation)}`:''}`]:[])));
 current.current=leaseKey;reviewed.current=reviewedKey;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;};},[]);
 useEffect(()=>{epoch.current++;setReviewedKey('');setTaskPlan(null);setPlannedIds([]);},[leaseKey]);
 function revoke(){epoch.current++;setReviewedKey('');setTaskPlan(null);setPlannedIds([]);setPlanningFailed(false);}
 function setPlanningIntentEnabled(value:boolean){if(busy||flight.current!==null)return;revoke();setIntentEnabled(value);}
 function updatePlanningIntent(change:SetStateAction<CadTaskPlanIntent>){if(busy||flight.current!==null)return;revoke();setIntent(change);}
 function addPlanningGoal(){if(planningIntent.goals.length>=8)return;const id=`goal-${++serial.current}`;updatePlanningIntent(old=>({...old,goals:[...old.goals,{id,text:'',candidateIds:[]}]}));}
 function addPlanningConstraint(){if(planningIntent.constraints.length>=8)return;const id=`constraint-${++serial.current}`;updatePlanningIntent(old=>({...old,constraints:[...old.constraints,{id,text:''}]}));}
 function setPlanningIntentReviewed(value:boolean){if(busy||flight.current!==null)return;if(!value){revoke();return;}if(planningIntentEnabled&&planningIntentValid)setReviewedKey(leaseKey);}
 function start(){if(busy||flight.current!==null)return null;const ticket=++epoch.current;flight.current=ticket;setBusy(true);setPlanningFailed(false);return ticket;}
 function finish(ticket:number){if(flight.current!==ticket)return;flight.current=null;if(mounted.current)setBusy(false);}
 async function proposeTasks(){
  if(!planningModel||!draft.reviewNote.trim()||!planInputs.current||planningIntentEnabled&&!planningIntentReviewed)return;const ticket=start();if(ticket===null)return;const key=leaseKey,context=planInputs.current,choices=structuredClone(planningOptions),model=planningModel,instructions=draft.reviewNote,intent=planningIntentEnabled?structuredClone(planningIntent):undefined,requiresReview=planningIntentEnabled;
  setTaskPlan(null);setPlannedIds([]);const valid=()=>mounted.current&&epoch.current===ticket&&current.current===key&&planInputs.current===context&&(!requiresReview||reviewed.current===key);
  try{const response=await runTool('agent.plan_readonly_task',cadTaskPlanRequest(choices,model,instructions,intent));if(!valid())return;const plan=await readCadReviewedTaskPlan(response,choices,model,instructions,intent);if(valid()){setTaskPlan(plan);setPlannedIds([]);}}
  catch{if(valid())setPlanningFailed(true);}finally{finish(ticket);}
 }
 async function runProposedTasks(){
  const proposal=taskPlan?structuredClone(taskPlan):null,selection=[...plannedIds];if(!proposal||!selection.length||planningIntentEnabled&&!planningIntentReviewed)return;if(planInputs.current!==proposal.contextFingerprint){setTaskPlan(null);setPlannedIds([]);setPlanningFailed(true);return;}const ticket=start();if(ticket===null)return;const key=leaseKey,instructions=draft.reviewNote,intent=planningIntentEnabled?structuredClone(planningIntent):undefined;
  const valid=()=>mounted.current&&epoch.current===ticket&&current.current===key&&planInputs.current===proposal.contextFingerprint&&(!intent||reviewed.current===key);
  try{
   const opened=await openApplicationResult({resultId:proposal.resultId,sha256:proposal.resultSha256});if(!valid())return;const reopened=await readCadReviewedTaskPlan(opened,proposal.choices,proposal.modelId,instructions,intent);if(!valid())return;if(canonicalPlanValue(reopened.selectedIds)!==canonicalPlanValue(proposal.selectedIds))throw new Error('The sealed task proposal selection changed.');
   for(const id of selection){if(!valid())return;const choice=proposal.choices.find(item=>item.id===id);if(!choice||!reopened.selectedIds.includes(id))throw new Error('An unproposed task was selected.');const response=record(await enqueueTask({...choice.request,idempotencyKey:crypto.randomUUID(),metadata:{...choice.request.metadata,planningResultRef:{resultId:proposal.resultId,sha256:proposal.resultSha256,modelId:proposal.modelId}}})),job=cadBackgroundJob(response.job);if(!job)throw new Error('The proposed task was not retained.');if(!valid())return;setJobs(previous=>[job,...previous.filter(item=>item.jobId!==job.jobId)]);}
   if(!valid())return;await clearPreviewViewport({id:previewId}).catch(()=>{});if(!valid())return;setTaskOpen(false);setDocumentOpen(false);setTaskPlan(null);setPlannedIds([]);setJobsFailed(false);setDrawer(null);setScreen('home');
  }catch{if(valid())setPlanningFailed(true);}finally{finish(ticket);}
 }
 return {planningChoices,planningOptions,proposeTasks,runProposedTasks,planningIntentEnabled,setPlanningIntentEnabled,planningIntent,updatePlanningIntent,addPlanningGoal,addPlanningConstraint,planningIntentReviewed,setPlanningIntentReviewed,planningIntentValid,planningReviewedIntent,planningExclusionConflicts};
}
