import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useEffect,useRef,useState} from 'react';

import {COMPARE_TOOL,type PdfCompareSide} from '../domain/pdfComparison';
import {PDF_MATCH_CONTINUOUS_WINDOWS,PdfTextMatchProfileError,readPdfTextMatchCapability,pdfTextMatchSideKey,validPdfTextMatchQuery,pdfTextMatchIndexReference,readPdfTextMatchIndex,pdfTextMatchRequest,readPdfTextMatches,pdfTextMatchPreviewRequest,readPdfTextMatchPreview,type PdfTextMatchCapability,type PdfTextMatchIndex,type PdfTextMatchPage} from '../domain/pdfTextMatches';

type Input={sides:PdfCompareSide[];busy:boolean;locale:string;focusVersion?:number;viewport?:()=>{id:string;x:number;y:number;width:number;height:number}|null;onFocusCancel?:()=>void;onFocusStart?:(side:number)=>void;onFocusReady?:(side:number)=>void};
export function usePdfComparisonTextMatches({sides,busy,locale,focusVersion=0,onFocusStart,onFocusReady,viewport,onFocusCancel}:Input){
  const sdk=useCadNativeSdk();

 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en;
 const [sideIndex,setSideIndex]=useState(0),[text,setText]=useState(''),[capability,setCapability]=useState<PdfTextMatchCapability|null>(null),[gateChecked,setGateChecked]=useState(false),[view,setView]=useState<PdfTextMatchPage|null>(null),
  [loading,setLoading]=useState<'search'|'next'|'continuous'|'preview'|null>(null),[flight,setFlight]=useState(false),[windowsThisRun,setWindowsThisRun]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),epoch=useRef(0),lock=useRef(false),indexes=useRef(new Map<string,PdfTextMatchIndex>());
 const key=(side:PdfCompareSide)=>{try{return pdfTextMatchSideKey(side);}catch{return '';}};
 const contextKey=JSON.stringify(sides.map(side=>[key(side),side.resultId,side.sha256,side.frame])),queryKey=JSON.stringify([contextKey,sideIndex,text]),currentQuery=useRef(queryKey);currentQuery.current=queryKey;
 const currentBusy=useRef(busy);currentBusy.current=busy;const currentFocus=useRef(focusVersion);currentFocus.current=focusVersion;
 const side=sides[sideIndex],sourceKey=side?key(side):'',page=view?.sourceKey===sourceKey&&view.request.text===text&&view.capabilityKey===capability?.key?view:null;
 const cachedIndex=indexes.current.get(sourceKey),verifiedIndex=cachedIndex?.capabilityKey===capability?.key?cachedIndex:undefined;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;};},[]);
 useEffect(()=>{epoch.current++;indexes.current.clear();setView(null);setLoading(null);setError('');setNotice('');},[contextKey]);
 useEffect(()=>{let active=true;setGateChecked(false);void Promise.resolve().then(()=>sdk.getContext()).then(value=>{if(active&&mounted.current){setCapability(readPdfTextMatchCapability(value));setGateChecked(true);}}).catch(()=>{if(active&&mounted.current){setCapability(null);setGateChecked(true);}});return()=>{active=false;};},[contextKey]);
 useEffect(()=>{if(loading==='preview'){epoch.current++;setLoading(null);setNotice(t('匹配范围定位已由新的区域选择取消。','Match location was cancelled by the new regional selection.'));}},[focusVersion]);
 function reset(){epoch.current++;setView(null);setLoading(null);setError('');setNotice('');}
 function editText(value:string){reset();setText(value);}
 function selectSide(value:number){if(!Number.isSafeInteger(value)||value<0||value>=Math.min(2,sides.length))return;reset();setSideIndex(value);}
 function cancel(){if(loading==='preview')onFocusCancel?.();epoch.current++;setLoading(null);setError('');setNotice(t('已取消等待，已读窗口保留；迟到结果不会显示。当前请求结束前不会再发起扫描。','Waiting cancelled and completed windows retained. Late results are ignored; another scan waits for the current request to settle.'));}
 async function refreshCapability(){if(lock.current||busy)return;const ticket=++epoch.current,query=queryKey,valid=()=>mounted.current&&epoch.current===ticket&&currentQuery.current===query;try{const next=readPdfTextMatchCapability(await sdk.getContext());if(!valid())return;if(next?.key!==capability?.key)reset();setCapability(next);setGateChecked(true);}catch{if(valid()){reset();setCapability(null);setGateChecked(true);}}}
 async function scan(next=false,continuous=false){
  if(busy||lock.current||!side||!sourceKey||!capability||!validPdfTextMatchQuery(text)||next&&!page?.result.textMatches.nextCursor)return;
  const ticket=++epoch.current,query=queryKey,selected=JSON.parse(JSON.stringify(side)) as PdfCompareSide,authority=capability,rawText=text,budget=continuous?PDF_MATCH_CONTINUOUS_WINDOWS:1;
  let previous=next?page!:undefined;lock.current=true;setFlight(true);setLoading(continuous?'continuous':next?'next':'search');setWindowsThisRun(0);setError('');setNotice('');if(!next)setView(null);
  const valid=()=>mounted.current&&epoch.current===ticket&&currentQuery.current===query&&!currentBusy.current;
  try{
   const fresh=readPdfTextMatchCapability(await sdk.getContext());if(!valid())return;
   if(fresh?.key!==authority.key){setCapability(fresh);setView(null);setNotice(t('应用授权或发布凭据已变化，请核对后重新搜索。','Application authority or the release receipt changed. Review it and search again.'));return;}
   let index=indexes.current.get(sourceKey);if(index?.capabilityKey!==authority.key)index=undefined;
   if(!index){const opened=await sdk.openApplicationResult({resultId:selected.index!.indexResultId,sha256:selected.index!.indexResultSha256});if(!valid())return;
    const reference=pdfTextMatchIndexReference(opened,selected,authority),bytes=await sdk.readBinary({resultId:reference.resultId,artifactIndex:reference.artifactIndex});if(!valid())return;
    index=await readPdfTextMatchIndex(opened,bytes,selected,authority);if(!valid())return;indexes.current.set(sourceKey,index);}
   for(let window=0;window<budget;window++){
    if(!valid())return;const request=pdfTextMatchRequest(selected,rawText,previous,index),response=await sdk.runTool(COMPARE_TOOL,{...request});if(!valid())return;
    const parsed=readPdfTextMatches(response,selected,index,authority,request,previous);if(!valid())return;setView(parsed);setWindowsThisRun(window+1);previous=parsed;
    if(parsed.result.textMatches.pageComplete||parsed.result.textMatches.matches.length)break;
    if(window+1===budget&&continuous)setNotice(t(`本次连续扫描已达 ${budget} 个窗口，尚未完成；可继续扫描。`,`This run reached its ${budget}-window limit and remains incomplete. Continue explicitly.`));
   }
  }catch(error){if(valid())setError(error instanceof PdfTextMatchProfileError?t('当前封存索引的来源版本尚未通过本次应用的核验。原索引及现有对比已保留；请使用具有对应资格的应用版本，不会自动重建索引。','This application publication has not qualified the sealed index source version. The existing index and comparison are retained. Use a publication with the matching qualification; indexes are not rebuilt automatically.'):t('无法核验本次原生匹配的来源、封存范围或扫描进度。已读取的窗口已保留；可重试或重建当前索引。','The native match source, sealed ranges or scan progress could not be verified. Completed windows were retained; retry or rebuild the current index.'));}
  finally{lock.current=false;if(mounted.current){setFlight(false);if(epoch.current===ticket)setLoading(null);}}
 }
 async function preview(matchId:string){
  if(busy||lock.current||!side||!page||!capability)return;const ticket=++epoch.current,query=queryKey,version=focusVersion,selected=JSON.parse(JSON.stringify(side)) as PdfCompareSide,matched=page,authority=capability;
  lock.current=true;setFlight(true);setLoading('preview');setError('');setNotice('');
  const valid=()=>mounted.current&&epoch.current===ticket&&currentQuery.current===query&&currentFocus.current===version&&!currentBusy.current;
  try{const fresh=readPdfTextMatchCapability(await sdk.getContext());if(!valid())return;if(fresh?.key!==authority.key){setCapability(fresh);setView(null);setNotice(t('应用授权或发布凭据已变化，请重新搜索。','Application authority or the release receipt changed. Search again.'));return;}
   const request=pdfTextMatchPreviewRequest(selected,matched,matchId),rect=viewport?.();if(!rect||rect.id!=='drawing-main'||![rect.x,rect.y,rect.width,rect.height].every(Number.isFinite)||rect.width<100||rect.height<100)throw new Error('The current drawing viewport is unavailable.');onFocusStart?.(sideIndex);if(!valid())return;const response=await sdk.previewDocument({...request,viewport:{...rect}});if(!valid())return;const state=readPdfTextMatchPreview(response,request);onFocusReady?.(sideIndex);
   setNotice(state==='focused'?t('已在共用预览中定位原生匹配的字形包围范围；未提供字形四角或可见墨迹证明。','The shared preview located the native match glyph bounds; glyph quadrilaterals and painted visibility remain unavailable.'):t('已打开原图，匹配范围焦点暂不支持。原文及来源范围已保留。','Original opened; the match focus is currently unsupported. Original text and source ranges were retained.'));
  }catch{if(valid()){onFocusCancel?.();setError(t('无法核验共用预览的匹配焦点。原文与来源范围已保留，可重试。','The shared preview match focus could not be verified. Original text and ranges were retained; retry.'));}}
  finally{lock.current=false;if(mounted.current){setFlight(false);if(epoch.current===ticket)setLoading(null);}}
 }
 return {sideIndex,text,side,sourceKey,capability,gateChecked,verifiedIndex,page,loading,flight,windowsThisRun,error,notice,editText,selectSide,cancel,refreshCapability,scan,preview,validQuery:validPdfTextMatchQuery(text)};
}
