import {CadButton} from "../../../native/NativeCadControls";
import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';

import {COMPARE_TOOL,type PdfCompareSide} from '../domain/pdfComparison';
import {pdfHybridSideKey,pdfHybridRegionQueryRequest,readPdfHybridRegionQuery,readStoredPdfHybridRegionQuery,type PdfHybridStoredExpectation,type PdfHybridRegionEvidence,type PdfHybridRegion,type PdfHybridQueryPage,type PdfPageCoverage,type PdfHybridStatus} from '../domain/pdfHybridRegions';
import {record} from '../../domain/value';
import {pdfNativeTextFocusBounds,type PdfNativeTextFocus} from '../domain/pdfNativeTextSearch';
import {PdfNativeTextSearch} from './PdfNativeTextSearch';
import {PdfComparisonTextMatches,type PdfTextMatchDisplayStatus} from './PdfComparisonTextMatches';

type View=PdfHybridQueryPage&{pageNumber:number;browsed:number;lastOrdinal:number};
type InlineReview={expectations:Array<PdfHybridStoredExpectation|null>;focusVersion:number;activeSide?:0|1|null;acquire:()=>number|null;isCurrent:(ticket:number)=>boolean;release:()=>void;onFocusStart:(side:number)=>void;onFocusReady:(side:number)=>void;onFocusCancel:()=>void};
type Props={sides:PdfCompareSide[];maps:Array<PdfHybridRegionEvidence|null>;coverage?:PdfPageCoverage[];busy:boolean;locale:string;viewport?:()=>{id:string;x:number;y:number;width:number;height:number}|null;inlineReview?:InlineReview};

export function PdfHybridRegionReview(props:Props){return props.inlineReview?<InlinePdfHybridRegionReview {...props} control={props.inlineReview}/>:<LegacyPdfHybridRegionReview {...props}/>;}

/** Only metadata is rendered here; all focus remains in the registered workspace canvas. */
function InlinePdfHybridRegionReview({sides,maps,busy,locale,viewport,control}:Props&{control:InlineReview}){
  const {runTool,previewDocument}=useCadNativeSdk();

 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en,caption=(i:number)=>i===0?'A':'B',area=(values:number[])=>values.map(n=>Number(n.toFixed(2))).join(' · ');
 const [selected,setSelected]=useState(['','']),[views,setViews]=useState<Array<View|null>>([null,null]),[loading,setLoading]=useState<number|null>(null),[error,setError]=useState('');
 const mounted=useRef(false),epoch=useRef(0),lock=useRef(false),controlRef=useRef(control);controlRef.current=control;
 const context=JSON.stringify([sides.map(side=>[side.file,side.number,side.frame,side.index,side.indexManifestSha256]),maps.map(map=>map?[map.sourceKey,map.resultId,map.sha256]:null),control.expectations]),live=useRef(context);live.current=context;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;};},[]);
 useEffect(()=>{epoch.current++;setSelected(['','']);setViews([null,null]);setError('');},[context]);
 useEffect(()=>{epoch.current++;setLoading(null);},[control.focusVersion]);
 const label=(status:PdfHybridStatus)=>({native_text:t('可读取原生文字','Native text available'),mixed_native_raster:t('原生文字与嵌入图像','Native text and embedded images'),raster_review:t('嵌入图像，需人工查看','Embedded images: manual review'),unmapped_text_review:t('字符映射需人工查看','Character mapping: manual review'),text_geometry_review:t('文字或图像位置需人工查看','Text or image position: manual review'),vector_review:t('矢量内容，需人工查看','Vector content: manual review'),no_text_evidence:t('未检出文字依据','No native text evidence')}[status]);
 const shortLabel=(status:PdfHybridStatus)=>({native_text:t('原生文字','Text'),mixed_native_raster:t('文字／图像','Text / image'),raster_review:t('嵌入图像','Image'),unmapped_text_review:t('字符映射','Mapping'),text_geometry_review:t('位置复核','Geometry'),vector_review:t('矢量内容','Vectors'),no_text_evidence:t('暂无文字依据','No text evidence')}[status]);
 const description=(i:number,cell:PdfHybridRegion)=>`${caption(i)} ${cell.column},${cell.row} · ${label(cell.status)} · ${t('文字','text')} ${cell.nativeTextRecords} / ${t('图像','images')} ${cell.imageRecords+cell.uncertainImageRecords} / ${t('矢量','vectors')} ${cell.vectorRecords}`;
 function restoreComparison(){epoch.current++;setLoading(null);control.onFocusCancel();}
 async function query(i:number,cell:PdfHybridRegion,next=false){
  const side=sides[i],map=maps[i],expected=control.expectations[i],previous=views[i];if(busy||lock.current||!side||!map||!expected||next&&(!previous?.nextCursor||previous.regionId!==cell.id))return;
  const rect=viewport?.();if(!rect||rect.id!=='drawing-main'||![rect.x,rect.y,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0){setError(t('当前画布尚未就绪，请恢复工作区后重试。','The workspace canvas is not ready. Restore it and retry.'));return;}
  const lease=control.acquire();if(lease===null)return;const ticket=++epoch.current,captured=context,owner=control;lock.current=true;setLoading(i);setError('');setSelected(old=>old.map((value,k)=>k===i?cell.id:value));
  const current=()=>mounted.current&&epoch.current===ticket&&live.current===captured&&controlRef.current.isCurrent(lease);
  try{
   const request=pdfHybridRegionQueryRequest(side,map,cell,next?previous!.nextCursor!:undefined),response=await runTool(COMPARE_TOOL,request);if(!current())return;
   const parsed=readStoredPdfHybridRegionQuery(response,side,map,cell,request,expected);
   if(next&&parsed.rows.length&&parsed.rows[0].ordinal<=previous!.lastOrdinal)throw new Error('The regional query did not advance.');
   setViews(old=>old.map((value,k)=>k===i?{...parsed,pageNumber:next?previous!.pageNumber+1:1,browsed:(next?previous!.browsed:0)+parsed.rows.length,lastOrdinal:parsed.rows.at(-1)?.ordinal??(next?previous!.lastOrdinal:-1)}:value));
   if(!next){
    owner.onFocusStart(i);if(!current())return;
    const opened=record(await previewDocument({resultId:side.resultId,artifactIndex:0,viewport:{...rect},nativeIndex:{indexResultId:map.indexResultId,indexResultSha256:map.indexResultSha256,queryResultId:parsed.resultId,queryResultSha256:parsed.sha256,focusQueryBounds:true}}));
    if(!current())return;const summary=record(opened.nativeSummary);
    if(opened.opened!==true||opened.mode!=='inline'||summary.indexResultId!==map.indexResultId||summary.queryResultId!==parsed.resultId||summary.focusQueryBounds!==true)throw new Error('The workspace focus was not verified.');
    owner.onFocusReady(i);
   }
  }catch{if(current()){setError(t('区域记录或画布定位未通过核验，请重新分析当前区域后重试。','Regional records or canvas focus could not be verified. Analyze the current area again and retry.'));owner.onFocusCancel();}}
  finally{lock.current=false;owner.release();if(mounted.current&&live.current===captured)setLoading(null);}
 }
 return <section className="cad-hybrid-review cad-hybrid-review--inline" aria-label={t('混合内容区域复核','Mixed-content regional review')}>
  <h3>{t('区域内容','Regional content')}</h3>
  <p>{t('依据已核验索引中的原生文字、嵌入图像放置和矢量记录分类；不判断扫描来源或可见性，不是完整转录、构件或工程量，也不会自动识别图片文字。','Categories use native text, embedded-image placements and vectors in the verified index. They do not prove scanning origin, visibility, full transcription, components or quantities. Image text recognition does not run automatically.')}</p>
  <p>{t('点击格子，在当前画布定位并读取该区域记录；没有返回记录时仍可查看格子范围。','Select a cell to locate it in the current canvas and read its records. An empty record page can still locate the cell extent.')}</p>
  {sides.slice(0,2).map((side,i)=>{const map=maps[i],view=views[i],cell=map?.cells.find(candidate=>candidate.id===selected[i]);return <article key={i} className="cad-hybrid-side"><h4>{caption(i)} · {side.file.name} · {t('页','p.')} {side.number}</h4>
   {map?<><p>{t('分析范围','Analysis bounds')}: {area(map.bounds)} pt · {map.columns} × {map.rows} · {map.indexComplete?t('索引完整','Index complete'):t('索引不完整','Index incomplete')}</p>
    <div className="cad-hybrid-inline-grid" role="group" aria-label={caption(i)+' '+t('区域内容格子','regional cells')}>{[...map.cells].sort((a,b)=>b.row-a.row||a.column-b.column).map(cell=><CadButton key={cell.id} type="button" disabled={busy||loading!==null} aria-label={description(i,cell)} title={description(i,cell)} aria-pressed={loading===null&&control.activeSide===i&&selected[i]===cell.id} data-hybrid-inline-cell={`${i}:${cell.id}`} onClick={()=>void query(i,cell)}><strong>{cell.column},{cell.row}</strong><span>{shortLabel(cell.status)}</span></CadButton>)}</div>
    {cell?<section className="cad-hybrid-selected" aria-label={caption(i)+' '+t('所选区域记录','selected regional records')}><h5>{description(i,cell)}</h5><p>{t('可映射字形','Mapped glyphs')} {cell.readableGlyphs} · {t('未映射字形','Unmapped glyphs')} {cell.unmappedGlyphs} · {t('文字位置待复核','Uncertain text geometry')} {cell.uncertainTextRecords} · {t('图像位置待复核','Uncertain image placements')} {cell.uncertainImageRecords}</p>{loading===i||control.activeSide===i?<CadButton type="button" onClick={restoreComparison}>{loading===i?t('取消区域定位','Cancel regional focus'):t('返回比较范围','Return to comparison extent')}</CadButton>:null}{view&&view.regionId===cell.id?<><p role="status">{t('查询页','Query page')} {view.pageNumber} · {t('本页 / 已读取','This page / read so far')} {view.rows.length} / {view.browsed} · {view.terminal?t('已到当前筛选末页','End of this selection'):t('仍有更多记录','More records remain')}</p><details key={cell.id} className="cad-hybrid-inline-records"><summary>{t('查看本页底层记录','View underlying records on this page')} · {view.rows.length}</summary><ol className="cad-hybrid-records">{view.rows.map(row=><li key={row.id}><strong>{({text:t('原生文字','Native text'),image:t('嵌入图像放置','Embedded image placement'),vector:t('矢量记录，需人工查看','Vector record: manual review'),clip:t('裁切边界','Clip boundary'),context:t('显示群组','Display group')})[row.kind]} · {row.ordinal+1}</strong>{row.text?<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{row.text}</pre>:<span>{area(row.bounds)} pt</span>}</li>)}</ol></details><CadButton type="button" disabled={busy||loading!==null||!view.nextCursor} onClick={()=>void query(i,cell,true)}>{t('读取区域下一页','Read next regional page')}</CadButton></>:null}</section>:null}
   </>:<p role="status">{t('当前比较范围与这一页没有交集，未分析此页。','The comparison area does not intersect this page. This side was not analyzed.')}</p>}
  </article>;})}
  {loading!==null?<p role="status">{t('正在读取并定位区域…','Reading and locating the region…')}</p>:null}
  {error?<p role="alert">{error}</p>:null}
 </section>;
}

function LegacyPdfHybridRegionReview({sides,maps,coverage,busy,locale,viewport}:Props){
  const {runTool,previewDocument}=useCadNativeSdk();

 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en,caption=(i:number)=>i===0?t('原版','Original'):t('修订版','Revised'),noteId=useId(),compatibilityId=useId();
 const [selected,setSelected]=useState(['','']),[focused,setFocused]=useState(['','']),[keyboardCell,setKeyboardCell]=useState(['','']),[views,setViews]=useState<Array<View|null>>([null,null]),[errors,setErrors]=useState(['','']),[loading,setLoading]=useState<number|null>(null);
 const [nativeFocus,setNativeFocus]=useState<PdfNativeTextFocus|null>(null),[nativeFocusVersion,setNativeFocusVersion]=useState(0),[matchFocusVersion,setMatchFocusVersion]=useState(0);
 const [nativeSearchStatus,setNativeSearchStatus]=useState<PdfTextMatchDisplayStatus>('checking'),[compatibilityChoice,setCompatibilityChoice]=useState<boolean|null>(null);
 const compatibilityExpanded=compatibilityChoice??nativeSearchStatus==='unavailable';
 const mounted=useRef(false),epoch=useRef(0),lock=useRef<number|null>(null);
 const contextKey=JSON.stringify([sides.map(side=>[side.file.resourceId,side.file.fileId,side.file.sha256,side.number,side.frame,side.index,(side as PdfCompareSide&{indexManifestSha256?:string}).indexManifestSha256]),maps.map(map=>map?[map.sourceKey,map.resultId,map.sha256]:null)]);
 const currentContext=useRef(contextKey);currentContext.current=contextKey;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;lock.current=null;};},[]);
 useEffect(()=>{epoch.current++;lock.current=null;setSelected(['','']);setFocused(['','']);setKeyboardCell(['','']);setViews([null,null]);setErrors(['','']);setLoading(null);setNativeFocus(null);setCompatibilityChoice(null);},[contextKey]);
 function locateNative(focus:PdfNativeTextFocus|null){setNativeFocus(focus);if(focus){setMatchFocusVersion(value=>value+1);epoch.current++;lock.current=null;setLoading(null);setSelected(['','']);setFocused(['','']);}}
 function locateMatch(){epoch.current++;lock.current=null;setLoading(null);setSelected(['','']);setFocused(['','']);setNativeFocus(null);setNativeFocusVersion(value=>value+1);}
 const label=(status:PdfHybridStatus)=>({native_text:t('原生文字','Native text'),mixed_native_raster:t('文字与图像放置并存','Text and image placements'),raster_review:t('图像区域待复核','Image region for review'),unmapped_text_review:t('字符映射待复核','Character mapping for review'),text_geometry_review:t('文字或图像位置待复核','Text or image geometry for review'),vector_review:t('矢量内容待复核','Vectors for review'),no_text_evidence:t('未检出文字依据','No text evidence')}[status]);
 const format=(value:number|null|undefined)=>value===null||value===undefined?t('未知','Unknown'):value.toLocaleString(locale),area=(bounds:number[])=>bounds.map(value=>Number(value.toFixed(2))).join(' · ');
 const kind=(value:string)=>({text:t('原生文字','Native text'),vector:t('矢量记录','Vector record'),image:t('图像放置','Image placement'),clip:t('裁切边界','Clip boundary'),context:t('显示群组','Display group')}[value]??value);
 function validMap(i:number){const map=maps[i];try{return map&&pdfHybridSideKey(sides[i])===map.sourceKey?map:null;}catch{return null;}}
 function pageCoverage(i:number){const value=coverage?.[i],f=sides[i].frame,g=value?.frame;return value&&g&&g.pageFingerprint===f.pageFingerprint&&g.pageNumber===f.pageNumber&&g.width===f.width&&g.height===f.height&&g.rotation===f.rotation&&JSON.stringify(g.cropBox)===JSON.stringify(f.cropBox)?value:null;}
 function regionLabel(i:number,cell:PdfHybridRegion){return `${caption(i)} · ${t('区域','Region')} ${cell.column},${cell.row} · ${label(cell.status)} · ${t('原生文字记录','Native text records')} ${cell.nativeTextRecords} · ${t('矢量记录','Vector records')} ${cell.vectorRecords} · ${t('图像放置','Image placements')} ${cell.imageRecords} · ${t('位置待复核图像','Uncertain image placements')} ${cell.uncertainImageRecords}`;}
 function moveCell(i:number,map:PdfHybridRegionEvidence,cell:PdfHybridRegion,event:KeyboardEvent<HTMLButtonElement>){
  const step=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]} as Record<string,number[]>)[event.key];
  if(!step&&event.key!=='Home'&&event.key!=='End')return;event.preventDefault();
  const column=step?Math.max(1,Math.min(map.columns,cell.column+step[0])):event.key==='Home'?1:map.columns,row=step?Math.max(1,Math.min(map.rows,cell.row+step[1])):cell.row;
  const next=map.cells.find(candidate=>candidate.column===column&&candidate.row===row);if(!next)return;
  setKeyboardCell(old=>old.map((value,k)=>k===i?next.id:value));event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-hybrid-cell="${i}:${next.id}"]`)?.focus();
 }
 async function query(i:number,cell:PdfHybridRegion,next=false){
  const side=sides[i],map=validMap(i),previous=views[i];if(busy||lock.current!==null||!map||next&&(!previous?.nextCursor||previous.regionId!==cell.id||previous.sourceKey!==map.sourceKey))return;
  const ticket=++epoch.current,context=contextKey;lock.current=ticket;setLoading(i);setNativeFocus(null);setNativeFocusVersion(value=>value+1);setMatchFocusVersion(value=>value+1);setErrors(old=>old.map((value,k)=>k===i?'':value));
  if(!next){setSelected(old=>old.map((value,k)=>k===i?cell.id:value));setFocused(old=>old.map((value,k)=>k===i?'':value));setViews(old=>old.map((value,k)=>k===i?null:value));}
  const valid=()=>mounted.current&&epoch.current===ticket&&currentContext.current===context;
  try{
   const request=pdfHybridRegionQueryRequest(side,map,cell,next?previous!.nextCursor!:undefined),response=await runTool(COMPARE_TOOL,request);
   if(!valid())return;const parsed=readPdfHybridRegionQuery(response,side,map,cell,request);
   if(next&&parsed.rows.length&&parsed.rows[0].ordinal<=previous!.lastOrdinal)throw new Error('The regional query did not advance.');
   const view:View={...parsed,pageNumber:next?previous!.pageNumber+1:1,browsed:(next?previous!.browsed:0)+parsed.rows.length,lastOrdinal:parsed.rows.at(-1)?.ordinal??(next?previous!.lastOrdinal:-1)};
   if(valid()){setViews(old=>old.map((value,k)=>k===i?view:value));setFocused(old=>old.map((value,k)=>k===i?'':value));}
  }catch{if(valid())setErrors(old=>old.map((value,k)=>k===i?t('区域证据暂不可用或来源已变化，请重新解析后重试。','Regional evidence is unavailable or its source changed. Analyze the pages again and retry.'):value));}
  finally{if(lock.current===ticket){lock.current=null;if(mounted.current&&currentContext.current===context)setLoading(null);}}
 }
 const disabled=busy||loading!==null;
 return <section className="cad-hybrid-review" aria-label={t('混合内容区域复核','Mixed-content regional review')}>
  <h3>{t('混合内容区域复核','Mixed-content regional review')}</h3>
  <p id={noteId}>{t('格子依据当前封存索引中的字形边界、矢量记录和图像仿射放置范围。计数不是可见像素、扫描判定、完整文字转录或工程量；同一记录可能跨多个格子。','Cells use native glyph bounds, vector records and affine image placements in the current sealed index. Counts do not prove visible pixels, scanning origin, full transcription or quantities; one record may cross several cells.')}</p>
  <p className="cad-hybrid-hint">{t('选择一个格子可读取该区域的限定记录；查询按包围范围筛选，可能与格内字形或图像足迹判定不同。不会自动识别图片文字。Tab 进入格子后，可用方向键移动，按 Enter 或空格读取。','Select a cell to read a bounded record page. Queries filter by record bounds and can differ from glyph or image-footprint checks in a cell. Image text recognition does not run automatically. Tab into the cells, move with arrow keys, then press Enter or Space to read.')}</p>
  <div className="cad-native-search-entry" data-native-search-primary={nativeSearchStatus==='available'?'cross-span':nativeSearchStatus==='unavailable'?'record':'checking'}>
   <PdfComparisonTextMatches sides={sides} busy={busy} locale={locale} focusVersion={matchFocusVersion} viewport={viewport} onFocusStart={locateMatch} onCapabilityStatusChange={setNativeSearchStatus}/>
   <div className="cad-native-search-compatibility">
    <CadButton type="button" className="cad-native-compatibility-toggle" aria-expanded={compatibilityExpanded} aria-controls={compatibilityId} onClick={()=>setCompatibilityChoice(!compatibilityExpanded)}>{nativeSearchStatus==='unavailable'?t('原生记录搜索（兼容模式）','Native record search (compatibility mode)'):t('高级／兼容：按原生记录搜索','Advanced / compatibility: search native records')}</CadButton>
    <p className="cad-native-compatibility-boundary">{nativeSearchStatus==='unavailable'?t('跨片段匹配当前未启用或未能核验。以下仅按单条原生文字记录匹配，不跨片段或跨行；未命中不能证明整页没有该文字。','Cross-span matching is not enabled or could not be verified. The search below matches one native text record at a time, without joining spans or lines. No match does not prove that the page lacks this text.'):t('记录搜索是可选兼容入口，仅匹配单条原生文字记录，不跨片段或跨行；不会代替跨片段匹配，也不代表完整文字检索。','Record search is an optional compatibility entry. It matches one native text record without joining spans or lines. It does not replace cross-span matching or prove complete text search.')}</p>
    <div id={compatibilityId} hidden={!compatibilityExpanded}><PdfNativeTextSearch sides={sides} busy={busy} locale={locale} focus={nativeFocus} onLocate={locateNative} focusVersion={nativeFocusVersion}/></div>
   </div>
  </div>
  <div className="cad-hybrid-pages">{sides.slice(0,2).map((side,i)=>{
   const map=validMap(i),page=pageCoverage(i),cell=map?.cells.find(cell=>cell.id===selected[i]),view=views[i]?.sourceKey===map?.sourceKey?views[i]:null,row=view?.rows.find(row=>row.id===focused[i]),ordered=map?[...map.cells].sort((a,b)=>b.row-a.row||a.column-b.column):[],tabCell=ordered.find(cell=>cell.id===keyboardCell[i])?.id??ordered[0]?.id;
   const image=row?.imageTransform,corners=image?[[image[4],image[5]],[image[0]+image[4],image[1]+image[5]],[image[0]+image[2]+image[4],image[1]+image[3]+image[5]],[image[2]+image[4],image[3]+image[5]]]:null;
   const nativeBounds=pdfNativeTextFocusBounds(nativeFocus,side,i);
   return <article key={i} className="cad-hybrid-side">
    <h4>{caption(i)} · {side.file.name}</h4>
    <div className="cad-hybrid-coverage" aria-label={`${caption(i)} ${t('页面样本覆盖','page sample coverage')}`}>
     <dl><div><dt>{t('文字样本 / 全页块数','Text samples / page blocks')}</dt><dd>{format(page?.text.sampled)} / {format(page?.text.total)}</dd></div><div><dt>{t('路径样本 / 全页路径','Path samples / page paths')}</dt><dd>{format(page?.vectors.sampledPaths)} / {format(page?.vectors.totalPaths)}</dd></div><div><dt>{t('样本保留几何项','Geometry items in sample')}</dt><dd>{format(page?.vectors.sampledItems)}</dd></div><div><dt>{t('全页图像放置','Page image placements')}</dt><dd>{format(page?.imagePlacements)}</dd></div></dl>
     <small>{page?.text.truncated===true?t('文字样本已截断。','The text sample is truncated.'):page?.text.truncated===false?t('文字样本未因块数或字符上限截断；这不代表完整转录。','The text sample is not truncated by its block or character budget; this does not prove full transcription.'):t('文字样本覆盖未知。','Text sample coverage is unknown.')} {page?.vectors.truncated===true?t('矢量样本已截断；它是源序前缀，不能当作整页覆盖。','The vector sample is truncated. It is a source-order prefix and does not cover the whole page.'):page?.vectors.truncated===false?t('当前矢量样本没有截断；它仍不证明语义或可见性。','The current vector sample is not truncated; semantics and visibility remain unverified.'):t('矢量样本覆盖未知。','Vector sample coverage is unknown.')}</small>
    </div>
    {map?<p className="cad-hybrid-hint">{t('区域遍历完成','Regional scan complete')} · {map.indexComplete?t('索引完整','Index complete'):t('索引覆盖不完整','Index coverage incomplete')} · {t('本次遍历 / 全页索引记录','Scanned / full-page index records')} {format(map.scannedRecords)} / {format(map.totalRecordCount)} · {map.columns} × {map.rows}<br/>{t('分析范围','Analysis bounds')}: {area(map.bounds)} pt · {t('行号从页面下方起','Row numbers start at the bottom')}</p>:<p role="status" className="cad-hybrid-hint">{t('尚未取得当前两版的区域证据。请先“解析混合内容”。','Current regional evidence is unavailable. Choose Analyze mixed content first.')}</p>}
    <figure className="cad-hybrid-figure"><figcaption>{caption(i)} · {t('原图与区域格子','original page and regional cells')}</figcaption>
     <div className="cad-hybrid-page" style={{aspectRatio:`${side.frame.width}/${side.frame.height}`}}>
      <img src={side.url} alt={`${caption(i)} ${t('混合内容复核原图','original page for regional review')}`}/>
      {map?ordered.map(cell=><CadButton key={cell.id} type="button" className={`cad-hybrid-cell cad-hybrid-${cell.status}`} data-hybrid-cell={`${i}:${cell.id}`} aria-label={regionLabel(i,cell)} aria-describedby={noteId} aria-pressed={selected[i]===cell.id} title={regionLabel(i,cell)} tabIndex={cell.id===tabCell?0:-1} disabled={disabled} style={{left:`${cell.bounds[0]/side.frame.width*100}%`,top:`${(side.frame.height-cell.bounds[3])/side.frame.height*100}%`,width:`${(cell.bounds[2]-cell.bounds[0])/side.frame.width*100}%`,height:`${(cell.bounds[3]-cell.bounds[1])/side.frame.height*100}%`}} onFocus={()=>setKeyboardCell(old=>old.map((value,k)=>k===i?cell.id:value))} onKeyDown={event=>moveCell(i,map,cell,event)} onClick={()=>void query(i,cell)}><span>{cell.column},{cell.row}</span></CadButton>):null}
      {row?<svg className="cad-hybrid-source-bounds" viewBox={`0 0 ${side.frame.width} ${side.frame.height}`} aria-hidden="true"><rect x={row.bounds[0]} y={side.frame.height-row.bounds[3]} width={row.bounds[2]-row.bounds[0]} height={row.bounds[3]-row.bounds[1]}/>{corners?<polygon points={corners.map(([x,y])=>`${x},${side.frame.height-y}`).join(' ')}/>:null}</svg>:null}
      {nativeBounds?<svg className="cad-hybrid-source-bounds cad-native-text-bounds" viewBox={`0 0 ${side.frame.width} ${side.frame.height}`} role="img" aria-label={t('匹配文字记录范围','Matched text record bounds')}><rect x={nativeBounds[0]} y={side.frame.height-nativeBounds[3]} width={nativeBounds[2]-nativeBounds[0]} height={nativeBounds[3]-nativeBounds[1]}/></svg>:null}
     </div>
     {nativeBounds?<p className="cad-hybrid-hint">{t('匹配文字记录范围','Matched text record bounds')}: {area(nativeFocus!.row.bounds)} pt · {t('仅显示页内交集，不是精确字形或可见墨迹证明。','Only the intersection with this page is shown. This does not prove exact glyphs or painted visibility.')}</p>:null}
    </figure>
    {map?<details className="cad-hybrid-legend"><summary>{t('区域颜色说明与计数','Region colors and counts')}</summary><ul>{(['native_text','mixed_native_raster','raster_review','unmapped_text_review','text_geometry_review','vector_review','no_text_evidence'] as PdfHybridStatus[]).map(status=><li key={status}><span className={`cad-hybrid-swatch cad-hybrid-${status}`}/>{label(status)} · {map.cells.filter(cell=>cell.status===status).length}</li>)}</ul><small>{t('这里统计格子，不是互不重叠的对象总数。','These are cell counts, not distinct object totals.')}</small></details>:null}
    {cell?<section className="cad-hybrid-selected" aria-label={`${caption(i)} ${t('所选区域证据','selected regional evidence')}`}>
     <h5>{t('区域','Region')} {cell.column},{cell.row} · {label(cell.status)}</h5><p>{area(cell.bounds)} pt</p>
     <dl><div><dt>{t('原生文字记录','Native text records')}</dt><dd>{format(cell.nativeTextRecords)}</dd></div><div><dt>{t('可映射字形','Mapped glyphs')}</dt><dd>{format(cell.readableGlyphs)}</dd></div><div><dt>{t('矢量记录','Vector records')}</dt><dd>{format(cell.vectorRecords)}</dd></div><div><dt>{t('图像放置','Image placements')}</dt><dd>{format(cell.imageRecords)}</dd></div><div><dt>{t('待复核文字 / 字符','Uncertain text / unmapped glyphs')}</dt><dd>{format(cell.uncertainTextRecords)} / {format(cell.unmappedGlyphs)}</dd></div><div><dt>{t('位置待复核图像','Uncertain image placements')}</dt><dd>{format(cell.uncertainImageRecords)}</dd></div></dl>
     {loading===i?<p role="status">{t('正在读取区域记录…','Reading regional records…')}</p>:null}
     {view?<><p role="status">{t('查询页','Query page')} {view.pageNumber} · {t('当前记录 / 已读取','Current records / read so far')} {view.rows.length} / {view.browsed}<br/>{view.terminal?t('当前筛选已到末页；记录仍不证明可见性或完整语义。','The current selection reached its last page; records still do not prove visibility or complete semantics.'):t('区域记录尚未读完，可继续读取下一页。','More regional records remain. Read the next page to continue.')}</p>
      <ol className="cad-hybrid-records">{view.rows.map(row=><li key={row.id}><CadButton type="button" disabled={disabled} aria-pressed={focused[i]===row.id} onClick={()=>{setNativeFocus(null);setNativeFocusVersion(value=>value+1);setMatchFocusVersion(value=>value+1);setFocused(old=>old.map((value,k)=>k===i?row.id:value));}}><strong>{kind(row.kind)} · {row.ordinal+1}</strong><span>{row.text?`${row.text.slice(0,160)}${row.text.length>160?'…':''}`:area(row.bounds)+' pt'}</span></CadButton></li>)}</ol>
      {row?<div className="cad-hybrid-record-detail"><strong>{t('已定位记录包围范围','Located record bounds')}</strong><p>{area(row.bounds)} pt</p><small>{row.id}</small>{row.kind==='image'?<p>{t('蓝框为记录包围范围，橙线为图像仿射放置四角；都不证明遮罩、遮挡后的可见范围。','Blue marks the record bounds; orange marks affine image-placement corners. Neither proves visibility after masking or occlusion.')} {row.pixelWidth} × {row.pixelHeight} px</p>:<p>{t('包围范围不是精确墨迹、字形四角或可见性证明。','Bounds do not prove precise ink, glyph quadrilaterals or painted visibility.')}</p>}{row.text?<details><summary>{t('查看此记录原生文字','View native text in this record')}</summary><pre>{row.text}</pre></details>:null}</div>:null}
      <CadButton type="button" className="cad-hybrid-next" disabled={disabled||!view.nextCursor} onClick={()=>void query(i,cell,true)}>{t('读取区域下一页','Read next regional page')}</CadButton>
     </>:null}
    </section>:null}
    {errors[i]?<p className="cad-hybrid-error" role="alert">{errors[i]}</p>:null}
   </article>;
  })}</div>
 </section>;
}
