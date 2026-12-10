import {useEffect,useRef,useState} from 'react';
import {useCadNativeSdk} from '../../native/CadNativeProvider';
import {comparisonLauncherCopy} from '../copy';
import {cadRunFromDocumentPage} from '../domain/jobs';
import {record} from '../domain/value';
import {initialDraft} from '../domain/workspace';
import type {PdfCompareFile,PdfComparisonLaunch} from '../pdf/domain/pdfComparison';
import type {ComparisonTask} from '../pdf/domain/pdfComparisonHistory';
import type {CadHistorySummary} from '../domain/types';
import {useComparisonTasks} from '../pdf/hooks/usePdfComparisonHistory';
import type {CadWorkspaceModel} from './useCadWorkspace';

/** Business orchestration formerly owned by the published App entry point. */
export function useCadWorkflowActions(workspace:CadWorkspaceModel,{onDrawingMode}:{onDrawingMode?:()=>void}={}){
  const {runTool}=useCadNativeSdk(),archive=useComparisonTasks();
  const [compareOpen,setCompareOpen]=useState(false),[compareError,setCompareError]=useState(''),[comparisonPreset,setComparisonPreset]=useState<PdfComparisonLaunch|null>(null);
  const mounted=useRef(false),launching=useRef(false),drawingMode=useRef(onDrawingMode);drawingMode.current=onDrawingMode;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const comparisonAvailable=workspace.bindings.current.tools.includes('agent.inspect_drawing_document');
  function openCompare(){if(workspace.busy||!comparisonAvailable)return;workspace.setToolsOpen(false);setCompareError('');setCompareOpen(true);drawingMode.current?.();}
  function closeCompare(){if(!workspace.busy&&!launching.current)setCompareOpen(false);}
  function exactSource(file:PdfCompareFile){
    return /\.pdf$/iu.test(file.name)&&workspace.filesRef.current.filter(source=>source.fileId===file.fileId&&source.resourceId===file.resourceId&&source.sha256===file.sha256).length===1;
  }
  async function launchComparison(a:PdfCompareFile,aPage:number,b:PdfCompareFile,bPage:number){
    if(workspace.busy||launching.current)return;
    const copy=comparisonLauncherCopy(workspace.locale);
    if(!comparisonAvailable||![aPage,bPage].every(value=>Number.isSafeInteger(value)&&value>=1&&value<=500)||!exactSource(a)||!exactSource(b)){
      setCompareError(copy.choose);return;
    }
    if(a.resourceId===b.resourceId&&a.fileId===b.fileId&&aPage===bPage){setCompareError(copy.same);return;}
    launching.current=true;setCompareError('');
    try{await workspace.perform(async()=>{
      try{
        const page=await runTool('agent.inspect_drawing_document',{operation:'page',fileId:a.fileId,expectedSourceSha256:a.sha256,pageNumber:aPage,rotation:0});
        if(!mounted.current)throw new DOMException('CAD session closed','AbortError');
        if(!exactSource(a)||!exactSource(b))throw new Error('Comparison source changed.');
        const next=cadRunFromDocumentPage(page,{...initialDraft,task:'evidence',scope:'document_page',outputName:a.name.replace(/\.pdf$/iu,'').slice(0,120)});
        if(next.drawing.fileId!==a.fileId||next.drawing.sourceResourceId!==a.resourceId||next.drawing.sourceSha256!==a.sha256
          ||record(next.inspection.result.page).pageNumber!==aPage||record(next.reviewDrawing?.coordinateFrame).rotation!==0)throw new Error('Comparison page source changed.');
        const pair:PdfComparisonLaunch={primary:{fileId:a.fileId,resourceId:a.resourceId,sha256:a.sha256,pageNumber:aPage},secondary:{fileId:b.fileId,resourceId:b.resourceId,sha256:b.sha256,pageNumber:bPage}};
        next.name=(a.name.replace(/\.pdf$/iu,'')+' ↔ '+b.name.replace(/\.pdf$/iu,'')).slice(0,120);next.draft={...next.draft,outputName:next.name};
        // The comparison archive must never point to an unsaved session-only run.
        await workspace.retainRun(next,true);
        if(!workspace.historyVersions.current.get(next.id)||workspace.saveFailures.current.has(next.id)
          ||workspace.savedReviews.current.get(next.id)!==JSON.stringify(next.reviewDrawing??null))throw new Error('The comparison source page was not saved.');
        await archive.save({taskId:next.id,launch:pair,status:'ready',updatedAt:new Date().toISOString()});
        if(!mounted.current)return;
        workspace.setRuns(previous=>[next,...previous.filter(item=>item.id!==next.id)]);
        setComparisonPreset(pair);workspace.setGeoMode('drawing');await workspace.showRun(next,'comparison');
        if(mounted.current){setCompareOpen(false);drawingMode.current?.();}
      }catch(error){if(mounted.current)setCompareError(copy.error);throw error;}
    });}finally{launching.current=false;}
  }
  async function openComparisonTask(item:CadHistorySummary|string){
    const taskId=typeof item==='string'?item:item.taskId,task=archive.items.find(saved=>saved.taskId===taskId);
    if(!task)return;
    await workspace.perform(async()=>{
      await workspace.restoreHistory(item,'comparison');
      if(!mounted.current)return;
      setComparisonPreset({...task.launch,...(task.receipt?{savedResult:task.receipt}:{})});workspace.setGeoMode('drawing');drawingMode.current?.();
    });
  }
  async function changeComparisonTask(status:ComparisonTask['status'],receipt?:ComparisonTask['receipt'],launch?:ComparisonTask['launch']){
    const owner=workspace.run;if(!owner)return;
    const prior=archive.items.find(saved=>saved.taskId===owner.id),pair=launch??prior?.launch??comparisonPreset;if(!pair)return;
    if(owner.drawing.fileId!==pair.primary.fileId||owner.drawing.sourceResourceId!==pair.primary.resourceId||owner.drawing.sourceSha256!==pair.primary.sha256
      ||record(owner.inspection.result.page).pageNumber!==pair.primary.pageNumber)throw new Error('Comparison task owner changed.');
    await archive.save({taskId:owner.id,launch:{primary:pair.primary,secondary:pair.secondary},status,updatedAt:new Date().toISOString(),...(receipt?{receipt}:{})});
  }
  return {workspace,comparisonAvailable,compareOpen,compareError,comparisonPreset,openCompare,closeCompare,launchComparison,openComparisonTask,changeComparisonTask,
    comparisonTasks:archive.items,comparisonTasksError:archive.error,comparisonTasksLoaded:archive.loaded,reloadComparisonTasks:archive.load};
}
export type CadWorkflowActions=ReturnType<typeof useCadWorkflowActions>;
