import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {useEffect,useRef,useState} from "react";

import {type CadHistoryPage,type CadHistorySummary} from "../domain/types";
import {historyMessages} from "../i18n/history";
import type {useCadWorkspaceState} from "./useCadWorkspaceState";

type Input=Pick<ReturnType<typeof useCadWorkspaceState>,"locale"|"setHistory"|"setHistoryPage"|"setHistoryLoading"|"setHistoryFailed"|"historyVersions">;
const PAGE_SIZE=10;
const normalized=(value:string)=>value.normalize("NFKC").trim().toLowerCase();

/** Querying and paging remain server-owned; local state only tracks navigation and stale responses. */
export function useCadHistoryPage({locale,setHistory,setHistoryPage,setHistoryLoading,setHistoryFailed,historyVersions}:Input){
  const {listTaskHistoryPage}=useCadNativeSdk();

  const [historyQuery,setHistoryQuery]=useState(""),[historyPageIndex,setHistoryPageIndex]=useState(0),[historyQueryFailure,setHistoryQueryFailure]=useState<""|"changed"|"tooLarge">("");
  const location=useRef<{query:string;index:number;cursor?:string}>({query:"",index:0}),cursorStack=useRef<Array<string|undefined>>([undefined]),epoch=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|undefined>();
  const historyCopy=historyMessages(locale);
  function cancelTimer(){if(timer.current!==undefined){clearTimeout(timer.current);timer.current=undefined;}}
  useEffect(()=>()=>{cancelTimer();epoch.current++;},[]);

  async function loadPage(query:string,index:number,cursor?:string){
    cancelTimer();const ticket=++epoch.current;
    setHistoryLoading(true);setHistoryFailed(false);setHistoryQueryFailure("");setHistory([]);
    try{
      const result=await listTaskHistoryPage({query,limit:PAGE_SIZE,...(cursor?{cursor}:index>0?{page:index+1}:{})}) as CadHistoryPage;
      if(ticket!==epoch.current)return;
      const page=result.page;
      if(page.mode!=="unified"||page.query!==normalized(query)||page.limit!==PAGE_SIZE||page.offset!==index*PAGE_SIZE
        ||!Number.isSafeInteger(page.total)||Number(page.total)<0||typeof page.hasNext!=="boolean"||page.legacyCursor!==null
        ||!Array.isArray(result.tasks)||result.tasks.length>PAGE_SIZE||new Set(result.tasks.map(task=>task.taskId)).size!==result.tasks.length
        ||page.hasNext!==(Number(page.offset)+result.tasks.length<Number(page.total))||page.hasNext&&!(typeof page.cursor==="string"&&page.cursor.length>0))throw Error("Invalid unified history page");
      location.current={query,index,...(cursor?{cursor}:{})};setHistoryPageIndex(index);setHistory(result.tasks);setHistoryPage(page);
      for(const task of result.tasks)if(task.lastOpenedAt)historyVersions.current.set(task.taskId,task.updatedAt);
    }catch(error){
      if(ticket!==epoch.current)return;
      const failure=error&&typeof error==="object"?error as {status?:unknown;code?:unknown}:{};
      setHistoryPage({cursor:null,legacyCursor:null});
      setHistoryFailed(true);setHistoryQueryFailure(failure.status===409&&failure.code==="STATE_CHANGED"?"changed":failure.status===413?"tooLarge":"");
    }finally{if(ticket===epoch.current)setHistoryLoading(false);}
  }
  function reset(query:string){cursorStack.current=[undefined];location.current={query,index:0};setHistoryPageIndex(0);return loadPage(query,0);}
  function changeHistoryQuery(value:string){
    const query=Array.from(value).slice(0,120).join("");setHistoryQuery(query);cancelTimer();epoch.current++;
    cursorStack.current=[undefined];location.current={query,index:0};setHistoryPageIndex(0);setHistory([]);setHistoryPage({cursor:null,legacyCursor:null});setHistoryFailed(false);setHistoryQueryFailure("");setHistoryLoading(true);
    timer.current=setTimeout(()=>{void loadPage(query,0);},250);
  }
  async function refreshHistory(manual=false){if(!manual)return;return reset(location.current.query);}
  async function clearHistoryQuery(){setHistoryQuery("");return reset("");}
  async function nextHistoryPage(page:CadHistoryPage["page"]){
    if(!page.hasNext||!page.cursor)return;
    const {query,index}=location.current;cursorStack.current[index+1]=page.cursor;cursorStack.current.length=index+2;
    return loadPage(query,index+1,page.cursor);
  }
  async function previousHistoryPage(){const {query,index}=location.current;if(index===0)return;return loadPage(query,index-1,cursorStack.current[index-1]);}
  async function goToHistoryPage(page:number){if(!Number.isSafeInteger(page)||page<1)return;cursorStack.current=[undefined];return loadPage(location.current.query,page-1);}
  return {historyQuery,historyPageIndex,historyQueryFailure,historyCopy,changeHistoryQuery,clearHistoryQuery,refreshHistory,nextHistoryPage,previousHistoryPage,goToHistoryPage};
}
