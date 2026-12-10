import {CadButton,CadInput,CadSelect} from "../../../native/NativeCadControls";
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import type {PdfCompareSide} from '../domain/pdfComparison';
import {validPdfComparisonBounds,pdfComparisonRangePoint,pdfComparisonRangeFromPoints,type PdfComparisonRange,type PdfComparisonBounds} from '../domain/pdfComparisonRange';

type Props={side:PdfCompareSide;value:PdfComparisonRange|null;busy:boolean;locale:string;onDraftChange:(pending:boolean)=>void;onApply:(bounds:PdfComparisonBounds|null)=>void};
type Point=[number,number];
export function PdfComparisonRange({side,value,busy,locale,onDraftChange,onApply}:Props){
 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en;
 const [mode,setMode]=useState<'page_overview'|'selected_region'>(value?.scope??'page_overview'),[coordinates,setCoordinates]=useState(value?.bounds?.map(String)??['','','','']);
 const [dirty,setDirty]=useState(false),[pickMode,setPickMode]=useState<'corners'|'drag'>('corners'),[selection,setSelection]=useState<{first:Point;last:Point}|null>(null),[error,setError]=useState(false),[zoom,setZoom]=useState(1);
 const pointer=useRef<{first:Point;last:Point;id?:number}|null>(null),tap=useRef<{id:number;x:number;y:number}|null>(null);
 const valueKey=JSON.stringify(value);
 useEffect(()=>{setMode(value?.scope??'page_overview');setCoordinates(value?.bounds?.map(String)??['','','','']);setDirty(false);setSelection(null);pointer.current=null;tap.current=null;setError(false);},[valueKey]);
 const entered=coordinates.map(text=>text.trim()===''?NaN:Number(text)),candidate=validPdfComparisonBounds(entered,side.frame)?entered:null;
 const ready=mode==='page_overview'||!!candidate&&!selection;
 function edit(){setDirty(true);setError(false);onDraftChange(true);}
 function stop(){pointer.current=null;tap.current=null;setSelection(null);}
 function choose(next:'page_overview'|'selected_region'){if(busy||next===mode)return;stop();setMode(next);edit();}
 function complete(first:Point,last:Point){stop();const bounds=pdfComparisonRangeFromPoints(first,last,side.frame);edit();if(bounds){setCoordinates(bounds.map(String));setError(false);}else{setCoordinates(['','','','']);setError(true);}}
 function point(event:PointerEvent<SVGSVGElement>,clamp=false){const svg=event.currentTarget,ctm=svg.getScreenCTM();if(!ctm)return null;const p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;const mapped=p.matrixTransform(ctm.inverse());return pdfComparisonRangePoint(mapped.x,mapped.y,side.frame,clamp);}
 function down(event:PointerEvent<SVGSVGElement>){if(busy||mode!=='selected_region'||event.button!==0)return;const p=point(event);if(!p)return;
  if(pickMode==='corners'){tap.current={id:event.pointerId,x:event.clientX,y:event.clientY};return;}
  edit();pointer.current={first:p,last:p,id:event.pointerId};setSelection({first:p,last:p});event.preventDefault();try{event.currentTarget.setPointerCapture(event.pointerId);}catch{}
 }
 function move(event:PointerEvent<SVGSVGElement>){if(pickMode==='corners'){if(tap.current&&Math.hypot(event.clientX-tap.current.x,event.clientY-tap.current.y)>8)tap.current=null;return;}
  const current=pointer.current;if(busy||!current||current.id!==event.pointerId)return;const p=point(event,true);if(p){pointer.current={...current,last:p};setSelection({first:current.first,last:p});}
 }
 function up(event:PointerEvent<SVGSVGElement>){if(busy)return;
  if(pickMode==='corners'){const currentTap=tap.current;tap.current=null;if(!currentTap||currentTap.id!==event.pointerId||Math.hypot(event.clientX-currentTap.x,event.clientY-currentTap.y)>8)return;const p=point(event);if(!p)return;
   if(pointer.current)complete(pointer.current.first,p);else{edit();pointer.current={first:p,last:p};setSelection({first:p,last:p});}return;
  }
  const current=pointer.current;if(!current||current.id!==event.pointerId)return;const p=point(event,true);if(p)complete(current.first,p);else stop();try{event.currentTarget.releasePointerCapture(event.pointerId);}catch{}
 }
 function apply(){if(busy||!ready)return;stop();setDirty(false);setError(false);if(mode==='page_overview')setCoordinates(['','','','']);onDraftChange(false);onApply(mode==='selected_region'?[...candidate!]:null);}
 function cancel(){if(busy)return;stop();setMode(value?.scope??'page_overview');setCoordinates(value?.bounds?.map(String)??['','','','']);setDirty(false);setError(false);onDraftChange(false);}
 const shown=selection?pdfComparisonRangeFromPoints(selection.first,selection.last,side.frame):candidate;
 return <section className="cad-comparison-range" aria-label={t('比较范围','Comparison range')}>
  <h3>{t('比较范围','Comparison range')}</h3>
  <small>{side.file.name} · {t('页','Page')} {side.number} · {side.frame.width} × {side.frame.height} pt</small>
  <p>{t('范围以原版主图的 PDF 页面点为准，Y 轴向上。先圈选或输入坐标，再明确应用；此范围独立于标题栏人工复核。','The range uses canonical PDF page points on the original page, with Y up. Draw or enter coordinates, then explicitly apply. This is independent of manual title-block review.')}</p>
  <div className="cad-range-actions" role="group" aria-label={t('范围模式','Range mode')}><CadButton type="button" disabled={busy} aria-pressed={mode==='page_overview'} onClick={()=>choose('page_overview')}>{t('整页概览','Page overview')}</CadButton><CadButton type="button" disabled={busy} aria-pressed={mode==='selected_region'} onClick={()=>choose('selected_region')}>{t('所选区域','Selected region')}</CadButton></div>
  <p className="cad-range-applied">{t('已应用范围','Applied range')}: {value?value.scope==='page_overview'?t('整页概览','Page overview'):`${t('所选区域','Selected region')} [${value.bounds!.join(', ')}] pt`:t('尚未应用','Not applied')}</p>
  {mode==='selected_region'?<>
   <div className="cad-range-actions"><CadButton type="button" disabled={busy} aria-pressed={pickMode==='corners'} onClick={()=>{stop();setPickMode('corners');}}>{t('选择两角','Choose two corners')}</CadButton><CadButton type="button" disabled={busy} aria-pressed={pickMode==='drag'} onClick={()=>{stop();setPickMode('drag');}}>{t('拖选矩形','Drag rectangle')}</CadButton><label>{t('主图缩放','Original zoom')}<CadSelect aria-label={t('主图范围缩放','Original range zoom')} value={zoom} disabled={busy} onChange={event=>setZoom(Number(event.target.value))}>{[1,2,4].map(n=><option value={n} key={n}>{n}×</option>)}</CadSelect></label></div>
   <p role="status">{selection?t('范围未完成，请选择对角或继续拖选；尚未应用。','Selection is incomplete. Choose the opposite corner or finish dragging; it is not applied.'):t('点击两个角或拖框，再点“应用比较范围”；也可精确输入下方坐标。','Choose two corners or drag, then apply the comparison range. You can also enter exact coordinates below.')}</p>
   <div className="cad-range-page-scroll"><svg className="cad-range-page" role="img" aria-label={t('主图比较范围选取','Original comparison range selection')} viewBox={`0 0 ${side.frame.width} ${side.frame.height}`} style={{width:`${zoom*100}%`,maxWidth:`calc(var(--cad-range-fit-height) * ${side.frame.width/side.frame.height*zoom})`,aspectRatio:`${side.frame.width}/${side.frame.height}`}} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={stop}>
    <image href={side.url} width={side.frame.width} height={side.frame.height} preserveAspectRatio="none"/>
    {shown?<rect x={shown[0]} y={side.frame.height-shown[3]} width={shown[2]-shown[0]} height={shown[3]-shown[1]} fill="#0f62fe22" stroke="#0f62fe" strokeWidth={side.frame.width/400} strokeDasharray={dirty?'12 7':undefined}/>:null}
    {selection?<circle cx={selection.first[0]} cy={side.frame.height-selection.first[1]} r={side.frame.width/120} fill="#0f62fe"/>:null}
   </svg></div>
   <fieldset className="cad-range-coordinates" disabled={busy}><legend>{t('范围坐标（PDF pt，Y 向上）','Range coordinates (PDF pt, Y up)')}</legend>{['X min','Y min','X max','Y max'].map((name,i)=><label key={name}>{name}<CadInput aria-label={`${t('比较范围','Comparison range')} ${name}`} type="number" step="any" min="0" max={i%2===0?side.frame.width:side.frame.height} value={coordinates[i]} onChange={event=>{stop();setCoordinates(old=>old.map((v,j)=>i===j?event.target.value:v));edit();}}/></label>)}</fieldset>
   {error||dirty&&!ready?<p className="cad-range-error" role="status">{t('请完成页内有效矩形：X min < X max，Y min < Y max。未完成或未应用时不能比较。','Complete a valid rectangle inside this page: X min < X max and Y min < Y max. Comparison is blocked until the range is complete and applied.')}</p>:null}
  </>:null}
  <div className="cad-range-actions"><CadButton type="button" disabled={busy||!ready||!dirty&&value!==null} onClick={apply}>{t('应用比较范围','Apply comparison range')}</CadButton><CadButton type="button" disabled={busy||!dirty} onClick={cancel}>{t('撤销范围编辑','Discard range edits')}</CadButton>{dirty?<strong role="status">{t('范围草稿尚未应用，比较已暂停。','Range draft not applied; comparison is paused.')}</strong>:null}</div>
 </section>;
}
