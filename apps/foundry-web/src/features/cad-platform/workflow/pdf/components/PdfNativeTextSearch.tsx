import {CadButton,CadInput,CadSelect} from "../../../native/NativeCadControls";
import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useEffect,useRef,useState} from 'react';

import {COMPARE_TOOL,type PdfCompareSide} from '../domain/pdfComparison';
import {pdfNativeTextSearchSideKey,pdfNativeTextSearchRequest,readPdfNativeTextSearch,pdfNativeTextPreviewRequest,readPdfNativeTextPreview,pdfNativeTextFocusBounds,validPdfNativeTextQuery,type PdfNativeTextPage,type PdfNativeTextRow,type PdfNativeTextFocus} from '../domain/pdfNativeTextSearch';

type Props={sides:PdfCompareSide[];busy:boolean;locale:string;focus:PdfNativeTextFocus|null;onLocate:(focus:PdfNativeTextFocus|null)=>void;focusVersion?:number};
export function PdfNativeTextSearch({sides,busy,locale,focus,onLocate,focusVersion=0}:Props){
  const sdk=useCadNativeSdk();

 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en,caption=(i:number)=>i===0?t('原版','Original'):t('修订版','Revised');
 const [sideIndex,setSideIndex]=useState(0),[text,setText]=useState(''),[view,setView]=useState<PdfNativeTextPage|null>(null),[loading,setLoading]=useState<'search'|'next'|'preview'|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),epoch=useRef(0),lock=useRef<number|null>(null);
 function sideKey(side:PdfCompareSide){try{return pdfNativeTextSearchSideKey(side);}catch{return null;}}
 const contextKey=JSON.stringify(sides.map(side=>[sideKey(side),side.resultId,side.sha256,side.frame])),currentContext=useRef(contextKey);currentContext.current=contextKey;
 const side=sides[sideIndex],sourceKey=side?sideKey(side):null,page=view?.sourceKey===sourceKey&&view.queryText===text?view:null;
 const currentQuery=useRef('');currentQuery.current=JSON.stringify([sideIndex,text]);
 const currentFocusVersion=useRef(focusVersion);currentFocusVersion.current=focusVersion;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;lock.current=null;};},[]);
 useEffect(()=>{epoch.current++;lock.current=null;setView(null);setLoading(null);setError('');setNotice('');onLocate(null);},[contextKey]);
 useEffect(()=>{if(loading==='preview'){epoch.current++;lock.current=null;setLoading(null);setError('');setNotice(t('文字定位已由新的区域选择取消。','Text location was cancelled by the new regional selection.'));}},[focusVersion]);
 function reset(){epoch.current++;lock.current=null;setView(null);setLoading(null);setError('');setNotice('');onLocate(null);}
 function cancel(){epoch.current++;lock.current=null;setLoading(null);setError('');setNotice(t('已取消等待；迟到的结果不会显示。','Waiting cancelled; late results will not be displayed.'));}
 async function search(next=false){
  if(busy||lock.current!==null||!side||!sourceKey||!validPdfNativeTextQuery(text)||next&&!page?.nextCursor)return;
  const ticket=++epoch.current,context=contextKey,query=currentQuery.current,previous=next?page!:undefined;lock.current=ticket;setLoading(next?'next':'search');setError('');setNotice('');onLocate(null);if(!next)setView(null);
  const valid=()=>mounted.current&&epoch.current===ticket&&currentContext.current===context&&currentQuery.current===query;
  try{const request=pdfNativeTextSearchRequest(side,text,previous),response=await sdk.runTool(COMPARE_TOOL,request);if(!valid())return;const parsed=readPdfNativeTextSearch(response,side,request,previous);if(valid())setView(parsed);}
  catch{if(valid())setError(t('原生文字搜索暂不可用或来源、索引已变化。请核对当前页并重建索引后重试。','Native text search is unavailable or its source/index changed. Check the current page, rebuild the index and retry.'));}
  finally{if(lock.current===ticket){lock.current=null;if(valid())setLoading(null);}}
 }
 async function preview(row:PdfNativeTextRow){
  if(busy||lock.current!==null||!side||!page)return;
  const ticket=++epoch.current,context=contextKey,query=currentQuery.current,version=focusVersion;lock.current=ticket;setLoading('preview');setError('');setNotice('');
  const valid=()=>mounted.current&&epoch.current===ticket&&currentContext.current===context&&currentQuery.current===query&&currentFocusVersion.current===version;
  try{const request=pdfNativeTextPreviewRequest(side,page,row.id),opened=await sdk.previewDocument(request);if(!valid())return;const state=readPdfNativeTextPreview(opened,request);if(valid()){onLocate({sourceKey:page.sourceKey,sideIndex,row});setNotice(state==='unavailable'?t('已打开原图，记录焦点暂不支持。可用当前原图框查看匹配文字记录范围。','Original opened; this record focus is currently unsupported. Use the current-page marker to review the matched text record bounds.'):t('已在共用预览中定位匹配文字记录范围；不是精确字形或可见墨迹证明。','The shared preview located the matched text record bounds; this does not prove exact glyphs or painted visibility.'));}}
  catch{if(valid())setError(t('未能核验共用预览的文字焦点。搜索记录已保留，可重试或在当前原图标记。','The shared preview text focus could not be verified. Search records were retained; retry or mark the current original.'));}
  finally{if(lock.current===ticket){lock.current=null;if(valid())setLoading(null);}}
 }
 const disabled=busy||loading!==null;
 return <section className="cad-native-text-search" aria-label={t('当前页原生文字搜索','Current-page native text search')}>
  <h4>{t('当前页原生文字搜索','Current-page native text search')}</h4>
  <p>{t('仅检索当前所选页的原生文字记录；按记录匹配，不跨文字片段拼接。定位显示匹配文字记录范围，不是精确字形。','Search native text records on the selected current page. Matches stay within each record and do not join text fragments. Locations show matched text record bounds, not exact glyphs.')}</p>
  <p className="cad-native-search-hint">{t('兼容字形并忽略大小写检索；输入空白原样保留，原生文字原文逐字显示。','Search uses compatibility normalization and ignores case. Input whitespace is preserved, and native record text is shown verbatim.')}</p>
  <div className="cad-native-search-controls"><label>{t('搜索哪一版','Search version')}<CadSelect aria-label={t('原生文字搜索版本','Native text search version')} value={sideIndex} disabled={disabled} onChange={event=>{reset();setSideIndex(Number(event.target.value));}}>{sides.slice(0,2).map((side,i)=><option key={i} value={i}>{caption(i)} · {side.file.name} · {t('页','Page')} {side.number}</option>)}</CadSelect></label><label>{t('包含文字','Text contains')}<CadInput aria-label={t('原生文字搜索内容','Native text search query')} value={text} maxLength={256} disabled={busy||loading==='preview'} onChange={event=>{reset();setText(event.target.value);}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();void search();}}}/></label></div>
  <div className="cad-native-search-actions"><CadButton type="button" disabled={disabled||!sourceKey||!validPdfNativeTextQuery(text)} onClick={()=>void search()}>{t('搜索当前页','Search current page')}</CadButton>{loading?<CadButton type="button" onClick={cancel}>{t('取消等待','Cancel waiting')}</CadButton>:null}<CadButton type="button" disabled={disabled||!focus} onClick={()=>onLocate(null)}>{t('清除文字定位','Clear text location')}</CadButton></div>
  {!sourceKey?<p role="status">{t('请先建立原生索引，无需先解析混合内容。','Build the native indexes first; mixed-content analysis is not required.')}</p>:null}
  {text&&!validPdfNativeTextQuery(text)?<p role="status">{t('请输入 1–256 字的有效关键词；全空白或控制字符不能用于搜索。','Enter a valid query of 1–256 characters; whitespace-only queries and control characters cannot be searched.')}</p>:null}
  {loading?<p role="status">{loading==='preview'?t('正在授权并打开共用原图预览…','Authorizing and opening the shared original preview…'):t('正在读取限定原生文字记录…','Reading a bounded page of native text records…')}</p>:null}
  {page?<><p role="status">{t('查询页','Query page')} {page.pageNumber} · {t('当前匹配记录 / 已读取','Current matching records / read so far')} {page.rows.length} / {page.browsed} · {t('全页索引记录','Page index records')} {page.totalRecordCount.toLocaleString(locale)}<br/>{page.terminal?t('当前查询已到末页；不代表原图文字完整可检索。','The current query reached its last page; this does not prove all source text is searchable.'):t('当前查询尚未读完，请显式读取下一页。','The current query is incomplete; read its next page explicitly.')}</p>{!page.indexComplete?<p className="cad-native-search-hint">{t('索引覆盖不完整；未命中不能证明原图没有该文字。','Index coverage is incomplete; no match does not prove that the original lacks this text.')}</p>:null}
   <details className="cad-native-search-provenance"><summary>{t('来源与检索封存引用','Source and sealed search references')}</summary><dl>{[
    ['fileId',side.file.fileId],['sourceSha256',side.file.sha256],['pageNumber',String(side.number)],['pageFingerprint',side.frame.pageFingerprint],['pageResultId',side.resultId],['pageResultSha256',side.sha256],
    ['indexResultId',side.index!.indexResultId],['indexResultSha256',side.index!.indexResultSha256],['indexManifestSha256',side.indexManifestSha256!],['queryResultId',page.resultId],['queryResultSha256',page.sha256],['text',JSON.stringify(page.queryText)],['limit','32']
   ].map(([name,value])=><div key={name}><dt>{name}</dt><dd data-native-reference={name}>{value}</dd></div>)}</dl></details>
   {!page.rows.length?<p className="cad-native-search-empty" role="status">{page.terminal&&page.browsed===0?t('当前原生索引未返回此关键词的匹配记录。','The current native index returned no records matching this query.'):t('本查询页没有匹配记录。','This query page has no matching records.')} {t('轮廓文字、图片中文字或分散在多个记录中的词语可能无法检索；不会自动运行 OCR 或视觉模型。','Outlined text, text in images or words split across records may not be searchable. OCR and visual models do not run automatically.')}</p>:null}
   <ol className="cad-native-search-hits">{page.rows.map(row=>{const location:PdfNativeTextFocus={sourceKey:page.sourceKey,sideIndex,row},bounded=side?pdfNativeTextFocusBounds(location,side,sideIndex):null,marked=focus?.sourceKey===location.sourceKey&&focus.sideIndex===sideIndex&&focus.row.id===row.id;return <li key={row.id}><strong>{caption(sideIndex)} · {t('原生文字记录','Native text record')} {row.ordinal+1}</strong><pre>{row.text}</pre><small>{t('记录包围范围','Record bounds')}: [{row.bounds.map(n=>Number(n.toFixed(2))).join(', ')}] pt</small><small className="cad-native-record-id">{row.id}</small><div className="cad-native-search-actions"><CadButton type="button" disabled={disabled} onClick={()=>void preview(row)}>{t('在共用预览中定位','Locate in shared preview')}</CadButton><CadButton type="button" disabled={disabled||!bounded} aria-pressed={marked} onClick={()=>onLocate(location)}>{t('在当前原图标记','Mark on current original')}</CadButton></div>{!bounded?<small>{t('记录范围未与当前页内有效矩形相交，无法在页内标记。','The record bounds have no non-empty intersection with the current page and cannot be marked within it.')}</small>:null}</li>;})}</ol>
   <CadButton type="button" disabled={disabled||!page.nextCursor} onClick={()=>void search(true)}>{t('读取文字下一页','Read next text page')}</CadButton>
  </>:null}
  {notice?<p className="cad-native-search-notice" role="status">{notice}</p>:null}{error?<p className="cad-native-search-error" role="alert">{error}</p>:null}
 </section>;
}
