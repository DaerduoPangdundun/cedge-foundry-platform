import {CadButton,CadInput} from "../../../native/NativeCadControls";
import {useState,type MouseEvent} from 'react';
import type {PdfCompareSide} from '../domain/pdfComparison';
import {fitPdfPointAlignment,pdfAlignmentPointFromPreview,pdfAlignmentSvgMatrix,transformPdfAlignmentPoint,type PdfAlignmentPoints,type PdfPointAlignmentProof} from '../domain/pdfPointAlignment';
import {PdfAlignmentAnchorPreview,type PdfAlignmentAnchorRegionReader} from './PdfAlignmentAnchorPreview';

type Draft=[string,string][][];
export function PdfPointAlignment({sides,busy,locale,applied,onEdit,onApply,onPreviewRegion}:{sides:PdfCompareSide[];busy:boolean;locale:string;applied:PdfPointAlignmentProof|null;onEdit:()=>void;onApply:(proof:PdfPointAlignmentProof)=>void;onPreviewRegion?:PdfAlignmentAnchorRegionReader}){
 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en;
 const [draft,setDraft]=useState<Draft>(()=>sides.map((_,i)=>[0,1,2].map(j=>{const point=applied?.points[i][j];return point?[String(point[0]),String(point[1])]:['',''];})));
 const [active,setActive]=useState(0),[opacity,setOpacity]=useState('50');
 const [views,setViews]=useState(()=>sides.map(side=>({zoom:1,x:side.frame.width/2,y:side.frame.height/2})));
 const points:PdfAlignmentPoints=draft.map(group=>group.map(pair=>pair.every(n=>n==='')?null:pair.map(n=>n.trim()===''?NaN:Number(n)) as [number,number]));
 const fit=fitPdfPointAlignment(sides.map(side=>side.frame),points),proof=fit.ready?fit.proof:null;
 const caption=(i:number)=>i===0?t('原版','Original'):t('修订版','Revised');
 const pointName=(j:number)=>j===2?t('校验点 3','Check point 3'):`${t('对应点','Matching point')} ${j+1}`;
 function change(i:number,j:number,pair:[string,string]){setDraft(old=>old.map((group,k)=>k===i?group.map((value,l)=>l===j?pair:value):group));onEdit();}
 function box(i:number){const frame=sides[i].frame,view=views[i],width=frame.width/view.zoom,height=frame.height/view.zoom;
  return {x:Math.max(0,Math.min(frame.width-width,view.x-width/2)),y:Math.max(0,Math.min(frame.height-height,view.y-height/2)),width,height};}
 function zoom(i:number,factor:number){const selected=points[i][active],point=selected?.every(Number.isFinite)?selected:null;setViews(old=>old.map((view,k)=>k===i?{zoom:Math.max(1,Math.min(16,view.zoom*factor)),x:point?.[0]??view.x,y:point?sides[i].frame.height-point[1]:view.y}:view));}
 function pan(i:number,dx:number,dy:number){const current=box(i);setViews(old=>old.map((view,k)=>k===i?{...view,x:Math.max(current.width/2,Math.min(sides[i].frame.width-current.width/2,current.x+current.width/2+dx*current.width/3)),y:Math.max(current.height/2,Math.min(sides[i].frame.height-current.height/2,current.y+current.height/2+dy*current.height/3))}:view));}
 function pick(i:number,event:MouseEvent<SVGSVGElement>){
  if(busy||event.button!==0)return;const svg=event.currentTarget,ctm=svg.getScreenCTM();if(!ctm)return;
  const screen=svg.createSVGPoint();screen.x=event.clientX;screen.y=event.clientY;const local=screen.matrixTransform(ctm.inverse());
  const point=pdfAlignmentPointFromPreview(local.x,local.y,sides[i].frame);if(point)change(i,active,[String(point[0]),String(point[1])]);
 }
 const reason=fit.ready?'':({invalid_points:t('点坐标须位于各自页面内。','Point coordinates must lie within their page.'),needs_points:t('请在两版各选取对应点 1 和 2。','Choose matching points 1 and 2 in both versions.'),incomplete_check:t('请补齐两版校验点 3，或清除两边的校验点。','Complete check point 3 on both versions or clear it on both.'),short_baseline:t('两点相距太近，请选取相距更远的共同位置。','The two points are too close. Choose more widely separated common locations.'),short_check:t('校验点太接近拟合点，请选取另一处相距更远的共同位置。','The check point is too close to a fitting point. Choose another, more distant common location.'),transform_limit:t('候选超出坐标对齐范围，请核对选点及两版比例。','The candidate exceeds alignment limits. Check selected points and page scales.')}[fit.reason]);
 const sameApplied=!!proof&&!!applied&&JSON.stringify(proof.points)===JSON.stringify(applied.points)&&JSON.stringify(proof.matrix)===JSON.stringify(applied.matrix);
 const checkPrimary=points[0][2],checkMapped=proof&&points[1][2]?transformPdfAlignmentPoint(proof.matrix,points[1][2]):null;
 const overlayBox=box(0),overlayViewBox=`${overlayBox.x} ${overlayBox.y} ${overlayBox.width} ${overlayBox.height}`;
 return <details className="cad-point-alignment"><summary>{t('两点对齐与独立校验','Two-point alignment and independent check')}</summary>
  <p>{t('在两版各选两处未改动的共同位置，优先使用相距较远的轴线交点。可再选第三处，独立检查偏差。','Choose two unchanged common locations in each version, preferably widely separated grid intersections. A third pair independently checks the fit.')}</p>
  <small>{t('仅校正平移、旋转和统一缩放。放大只改变预览视图；扫描拉伸或透视不由此校正。','Adjusts translation, rotation and uniform scale. Zoom magnifies this preview; it does not correct scan stretching or perspective.')}</small>
  <div className="cad-compare-actions" aria-label={t('当前选点','Current point')}>{[0,1,2].map(j=><CadButton key={j} type="button" disabled={busy} aria-pressed={active===j} onClick={()=>setActive(j)}>{pointName(j)} · {points.filter(group=>group[j]&&group[j]!.every(Number.isFinite)).length}/2</CadButton>)}<CadButton type="button" disabled={busy} onClick={()=>{setDraft(sides.map(()=>[['',''],['',''],['','']]));onEdit();}}>{t('清除全部选点','Clear all points')}</CadButton></div>
  <div className="cad-point-pages">{sides.map((side,i)=>{const view=box(i);return <article key={i}>
   <h4>{caption(i)} · {side.file.name}</h4>
   <div className="cad-compare-actions"><CadButton type="button" aria-label={`${caption(i)} ${t('放大选点图','zoom in')}`} disabled={busy||views[i].zoom===16} onClick={()=>zoom(i,2)}>＋</CadButton><CadButton type="button" aria-label={`${caption(i)} ${t('缩小选点图','zoom out')}`} disabled={busy||views[i].zoom===1} onClick={()=>zoom(i,.5)}>−</CadButton><CadButton type="button" disabled={busy} onClick={()=>setViews(old=>old.map((value,k)=>k===i?{zoom:1,x:side.frame.width/2,y:side.frame.height/2}:value))}>{t('整页','Full page')}</CadButton><small>{views[i].zoom}× · {pointName(active)}</small></div>
   <svg className="cad-point-page" role="img" aria-label={`${caption(i)} ${t('对齐选点图','alignment point picker')}`} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} style={{aspectRatio:`${side.frame.width}/${side.frame.height}`}} onClick={event=>pick(i,event)}>
    <image href={side.url} x="0" y="0" width={side.frame.width} height={side.frame.height} preserveAspectRatio="none"/>
    {points[i].map((point,j)=>point&&point.every(Number.isFinite)?<g key={j} className={j===active?'active':''}><circle cx={point[0]} cy={side.frame.height-point[1]} r={view.width/110} fill={j===2?'#fff1d4':'#e5efff'} stroke={j===2?'#a05a00':'#0f62fe'} strokeWidth={view.width/550}/><text x={point[0]+view.width/70} y={side.frame.height-point[1]-view.height/70} fontSize={view.width/45} fill={j===2?'#804000':'#003ea8'} stroke="white" strokeWidth={view.width/700} paintOrder="stroke">{j+1}</text></g>:null)}
   </svg>
   {views[i].zoom>1?<div className="cad-compare-actions">{([[-1,0,'←'],[0,-1,'↑'],[0,1,'↓'],[1,0,'→']] as const).map(([dx,dy,label])=><CadButton key={label} type="button" disabled={busy} aria-label={`${caption(i)} ${t('移动选点图','pan point picker')} ${label}`} onClick={()=>pan(i,dx,dy)}>{label}</CadButton>)}</div>:null}
   <div className="cad-point-coordinates">{[0,1].map(axis=><label key={axis}>{axis===0?'X':'Y'}<CadInput aria-label={`${caption(i)} ${pointName(active)} ${axis===0?'X':'Y'}`} type="number" step="0.1" min="0" max={axis===0?side.frame.width:side.frame.height} disabled={busy} value={draft[i][active][axis]} onChange={event=>{const value:[string,string]=[...draft[i][active]];value[axis]=event.target.value;change(i,active,value);}}/></label>)}<span>pt</span><CadButton type="button" disabled={busy} aria-label={`${caption(i)} ${t('清除','clear')} ${pointName(active)}`} onClick={()=>change(i,active,['',''])}>{t('清除此点','Clear point')}</CadButton></div>
   {onPreviewRegion?<PdfAlignmentAnchorPreview side={side} sideIndex={i} pointIndex={active} point={points[i][active]} busy={busy} locale={locale} onPreviewRegion={onPreviewRegion} onPick={point=>change(i,active,[String(point[0]),String(point[1])])}/>:null}
  </article>;})}</div>
  {proof?<>
   <p role="status">{t('旋转','Rotation')} {proof.rotationDegrees.toFixed(3)}° · {t('比例','Scale')} {proof.scale.toFixed(6)} · {t('独立校验偏差','Independent check residual')} {proof.checkResidual===null?t('尚未选取第三对点','Third pair not selected'):`${proof.checkResidual.toFixed(3)} pt`}</p>
   <small>{proof.checkResidual===null?t('两处拟合点重合不代表全页已对齐；建议增加第三对校验点。','Coincident fitting points do not prove full-page alignment. Add a third pair for checking.'):t('校验点没有参与拟合。请检查偏差及全页内容，再应用候选和确认对齐。','The check point is held out of fitting. Review its residual and the page content before applying and confirming alignment.')}</small>
   {proof.checkResidual!==null&&proof.checkResidual>2?<p role="alert" className="cad-compare-pair-warning">{t('校验点尚未重合，偏差大于 2 pt。请核对选点和叠加图，错位也会产生差异。','The check points differ by more than 2 pt. Review the landmarks and overlay; misalignment also creates differences.')}</p>:null}
   <figure className="cad-point-overlay"><figcaption>{t('对齐候选叠加预览 · 跟随原版选点图的缩放','Alignment candidate overlay · follows original picker zoom')}</figcaption><svg role="img" aria-label={t('两点对齐候选叠加预览','Two-point alignment candidate overlay')} viewBox={overlayViewBox} style={{aspectRatio:`${sides[0].frame.width}/${sides[0].frame.height}`}}>
    <image href={sides[0].url} width={sides[0].frame.width} height={sides[0].frame.height} preserveAspectRatio="none"/>
    <image href={sides[1].url} width={sides[1].frame.width} height={sides[1].frame.height} preserveAspectRatio="none" opacity={Number(opacity)/100} transform={`matrix(${pdfAlignmentSvgMatrix(proof.matrix,sides[0].frame.height,sides[1].frame.height).join(' ')})`}/>
    {checkPrimary&&checkMapped?<g stroke="#a05a00" strokeWidth={overlayBox.width/550} fill="none"><line x1={checkPrimary[0]} y1={sides[0].frame.height-checkPrimary[1]} x2={checkMapped[0]} y2={sides[0].frame.height-checkMapped[1]}/><circle cx={checkPrimary[0]} cy={sides[0].frame.height-checkPrimary[1]} r={overlayBox.width/110}/><path d={`M ${checkMapped[0]-overlayBox.width/110} ${sides[0].frame.height-checkMapped[1]} h ${overlayBox.width/55} M ${checkMapped[0]} ${sides[0].frame.height-checkMapped[1]-overlayBox.width/110} v ${overlayBox.width/55}`}/></g>:null}
   </svg><label>{t('修订版预览透明度','Revision preview opacity')}<CadInput type="range" aria-label={t('修订版对齐预览透明度','Revision alignment preview opacity')} min="0" max="100" value={opacity} onChange={event=>setOpacity(event.target.value)}/></label></figure>
  </>:<p role="status">{reason}</p>}
  <div className="cad-compare-actions"><CadButton type="button" disabled={busy||!proof||sameApplied} onClick={()=>{if(proof)onApply(proof);}}>{sameApplied?t('已应用选点对齐','Point alignment applied'):t('应用选点对齐候选','Apply point alignment candidate')}</CadButton><small>{t('应用后仍须勾选对齐复核，再开始对比。','After applying, explicitly confirm alignment before comparing.')}</small></div>
 </details>;
}
