import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useCallback,useEffect,useRef,useState} from 'react';

import {PDF_COMPARISON_STATE_KEY,persistPdfComparisonReceipt,readPdfComparisonStateEntry,type PdfComparisonReceipt} from '../domain/pdfComparisonHistory';

export function usePdfComparisonHistory(){
  const {loadApplicationState,saveApplicationState}=useCadNativeSdk();

 const [items,setItems]=useState<PdfComparisonReceipt[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState<unknown>(null);
 const mounted=useRef(false),generation=useRef(0),writing=useRef(false);
 const load=useCallback(async()=>{
  const ticket=++generation.current;setLoading(true);setError(null);
  try{const entry=readPdfComparisonStateEntry(await loadApplicationState({key:PDF_COMPARISON_STATE_KEY}));if(mounted.current&&ticket===generation.current)setItems(entry.items);}
  catch(cause){if(mounted.current&&ticket===generation.current)setError(cause);}
  finally{if(mounted.current&&ticket===generation.current)setLoading(false);}
 },[]);
 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;generation.current++;};},[load]);
 async function save(item:PdfComparisonReceipt){
  if(writing.current)return;writing.current=true;
  try{const saved=await persistPdfComparisonReceipt(item,{
   load:()=>loadApplicationState({key:PDF_COMPARISON_STATE_KEY}),
   save:(expectedRevision,value)=>saveApplicationState({key:PDF_COMPARISON_STATE_KEY,expectedRevision,value})
  });if(mounted.current){setItems(saved);setError(null);}}
  catch(cause){if(mounted.current)setError(cause);throw cause;}
  finally{writing.current=false;}
 }
 return {items,loading,error,load,save};
}

import {COMPARISON_TASKS_KEY,persistComparisonTask,readComparisonTasks,type ComparisonTask} from "../domain/pdfComparisonHistory";
import {record} from "../../domain/value";
export function useComparisonTasks(){
  const {loadApplicationState,saveApplicationState}=useCadNativeSdk();

 const [items,setItems]=useState<ComparisonTask[]>([]),[error,setError]=useState(false),[loaded,setLoaded]=useState(false);
 const mounted=useRef(true),queue=useRef<Promise<unknown>>(Promise.resolve());
 async function load(){try{const entry=record(await loadApplicationState({key:COMPARISON_TASKS_KEY}));const next=readComparisonTasks(entry.value);if(mounted.current){setItems(next);setError(false);setLoaded(true);}}catch{if(mounted.current){setError(true);setLoaded(true);}}}
 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;};},[]);
 function save(task:ComparisonTask){const work=queue.current.catch(()=>{}).then(async()=>{try{const next=await persistComparisonTask(task,{load:()=>loadApplicationState({key:COMPARISON_TASKS_KEY}),save:(expectedRevision,value)=>saveApplicationState({key:COMPARISON_TASKS_KEY,expectedRevision,value})});if(mounted.current){setItems(next);setError(false);}}catch(error){if(mounted.current)setError(true);throw error;}});queue.current=work;return work;}
 return {items,error,loaded,load,save};
}
