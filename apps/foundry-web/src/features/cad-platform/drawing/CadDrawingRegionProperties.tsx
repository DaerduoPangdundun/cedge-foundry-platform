import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,HTMLSelect} from '@blueprintjs/core';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {CadDrawingAngleField,CadDrawingLengthField} from './CadDrawingProperties';
import {cadDrawingRegionAnalyze,cadDrawingRegionVertexReference,cadRegionWorldPoint,cadRegionLocalPoint} from './cadDrawingRegion';

type Region=Extract<CadDrawingEntity,{kind:'region'}>;
type Analysis=ReturnType<typeof cadDrawingRegionAnalyze>;
export function CadDrawingRegionProperties({document,entities,editable,locale,onUpdate,activeVertexIndex}:{document:CadDrawingDocument;entities:readonly Region[];editable:boolean;locale:string;onUpdate:(entity:Region)=>boolean;activeVertexIndex?:number}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const [state,setState]=useState<{owner:CadDrawingDocument;ids:string;analyses:readonly Analysis[];error?:string}>(),ids=JSON.stringify(entities.map(entity=>entity.id));
 const entity=entities.length===1?entities[0]:undefined;
 const committedOwner=useRef({document,entity,editable});
 useLayoutEffect(()=>{committedOwner.current={document,entity,editable};});
 const update=(replacement:Region)=>{const owner=committedOwner.current;return owner.document===document&&owner.entity===entity&&owner.editable&&editable?onUpdate(replacement):false;};
 const [loopId,setLoopId]=useState(entity?.loops[0]?.id??''),[page,setPage]=useState(0);
 const geometryDetails=useRef<HTMLDetailsElement|null>(null);
 let activeVertex:ReturnType<typeof cadDrawingRegionVertexReference>|undefined;
 if(entity&&activeVertexIndex!==undefined){
  try{activeVertex=cadDrawingRegionVertexReference(entity,activeVertexIndex);}
  catch{/* A previous selection may briefly outlive its document's controls. */}
 }
 const activeLoopId=activeVertex?.loopId,activeLocalIndex=activeVertex?.vertexIndex;
 useLayoutEffect(()=>{setLoopId(entity?.loops[0]?.id??'');setPage(0);},[entity?.id]);
 useLayoutEffect(()=>{
  if(activeLoopId===undefined||activeLocalIndex===undefined)return;
  setLoopId(activeLoopId);
  setPage(Math.floor(activeLocalIndex/25));
  if(geometryDetails.current)geometryDetails.current.open=true;
 },[entity?.id,activeLoopId,activeLocalIndex]);
 useEffect(()=>{let current=true;try{const analyses=entities.map(cadDrawingRegionAnalyze);if(current)setState({owner:document,ids,analyses});}catch(error){if(current)setState({owner:document,ids,analyses:[],error:error instanceof Error?error.message:String(error)});}return()=>{current=false;};},[document,ids]);
 const analyses=state?.owner===document&&state.ids===ids?state.analyses:[],loop=entity?.loops.find(item=>item.id===loopId)??entity?.loops[0];
 const totalArea=analyses.reduce((sum,item)=>sum+item.filledArea,0),available=analyses.every(item=>item.filledBoundaryLength.value!==null),totalBoundary=analyses.reduce((sum,item)=>sum+(item.filledBoundaryLength.value??0),0);
 const number=(value:number)=>cadDrawingFormatNumber(value,locale);
 const currentPage=Math.min(page,Math.max(0,Math.ceil((loop?.points.length??0)/25)-1));
 const updateVertex=(index:number,axis:0|1,value:number)=>{
  if(!entity||!loop||!editable)return false;
  const point=loop.points[index];if(!point)return false;
  try{
   const drawingPoint=[...cadRegionWorldPoint(entity.frame,point)] as [number,number];
   drawingPoint[axis]=value;
   const localPoint=cadRegionLocalPoint(entity.frame,drawingPoint);
   return update({...entity,loops:entity.loops.map(item=>item.id===loop.id?{...item,points:item.points.map((point,i)=>i===index?localPoint:point)}:item)});
  }catch{return false;}
 };
 return <section aria-label={t('填充区域属性','Filled region properties')}>
  <dl className="cad-drawing-measurements"><div><dt>{t('填充区域数','Filled regions')}</dt><dd>{entities.length}</dd></div>{analyses.length===entities.length&&<><div><dt>{t('填充面积','Filled area')}</dt><dd>{number(totalArea*factor*factor)} {unit}²</dd></div><div><dt>{t('外露边界长度','Exposed boundary length')}</dt><dd>{available?`${number(totalBoundary*factor)} ${unit}`:t('暂不可计算','Unavailable')}</dd></div></>}</dl>
  {state?.owner===document&&state.error&&<p role="status">{state.error}</p>}
  {analyses.map((analysis,index)=><p style={{overflowWrap:'anywhere'}} key={entities[index]!.id} title={analysis.filledAreaMethod}>{t('边界计量方法','Boundary measurement')} · {analysis.filledBoundaryLength.method}{analysis.filledBoundaryLength.reason?` · ${analysis.filledBoundaryLength.reason}`:''}{analysis.filledBoundaryLength.errorEstimate!==undefined?` · ${t('数值误差估计','Estimated numerical error')} ${number(analysis.filledBoundaryLength.errorEstimate*factor)} ${unit}`:''}</p>)}
  {entity&&<><label className="cad-drawing-field"><span>{t('孤岛样式','Island style')}</span><HTMLSelect aria-label={t('孤岛样式','Island style')} value={entity.hatchStyle} disabled={!editable} options={[{value:0,label:t('交替填充','Normal')},{value:1,label:t('仅外层','Outer')},{value:2,label:t('忽略孤岛','Ignore islands')}]} onChange={event=>update({...entity,hatchStyle:Number(event.target.value) as 0|1|2})}/></label>
   {entity.sourcePattern&&<p>{t('源图案','Source pattern')} · {entity.sourcePattern.name}{!entity.sourcePattern.solid?` · ${t('当前显示为派生实心填充','Displayed as a derived solid fill')}`:''}</p>}
   {entity.sourceReconstruction&&<section aria-label={t('创建时边界重建','Boundary reconstruction at creation')} style={{minWidth:0}}>
    <dl style={{display:'grid',gridTemplateColumns:'minmax(0, 1fr) minmax(0, 1fr)',gap:'4px 12px',margin:'8px 0',alignItems:'start'}}>
     <dt>{t('重建方法','Reconstruction method')}</dt><dd style={{margin:0,minWidth:0,overflowWrap:'anywhere'}}>{entity.sourceReconstruction.method}</dd>
     <dt>{t('最大世界位移上界（米）','Maximum world displacement bound (m)')}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{cadDrawingFormatNumber(entity.sourceReconstruction.maxDeviationMetres,locale)} m</dd>
     <dt>{t('LINE 端点连接数','LINE endpoint joins')}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{entity.sourceReconstruction.lineJoins?.length??0}</dd>
    </dl>
    <p style={{margin:'4px 0',fontSize:12}}>{t('来源为创建时快照；当前面积和长度取自可编辑几何。','Provenance is a creation-time snapshot. Current area and length use the editable geometry.')}</p>
   </section>}
   <details ref={geometryDetails}><summary>{t('边界几何','Boundary geometry')}</summary><label className="cad-drawing-field"><span>{t('边界环','Boundary loop')}</span><HTMLSelect aria-label={t('边界环','Boundary loop')} value={loop?.id??''} options={entity.loops.map((item,index)=>({value:item.id,label:`${t('边界环','Loop')} ${index+1} · ${item.id}`}))} onChange={event=>{setLoopId(event.target.value);setPage(0);}}/></label>
   {loop&&<><p>{t('图纸坐标，单位随文档。','Drawing coordinates in document units.')}</p>
    {loop.points.length>25&&<nav aria-label={t('填充顶点分页','Region vertex pages')}><Button small minimal icon="chevron-left" disabled={currentPage===0} aria-label={t('上一页顶点','Previous vertices')} onClick={()=>setPage(currentPage-1)}/><span>{currentPage*25+1}–{Math.min((currentPage+1)*25,loop.points.length)} / {loop.points.length}</span><Button small minimal icon="chevron-right" disabled={(currentPage+1)*25>=loop.points.length} aria-label={t('下一页顶点','Next vertices')} onClick={()=>setPage(currentPage+1)}/></nav>}
    {loop.points.slice(currentPage*25,(currentPage+1)*25).map((point,offset)=>{
     const index=currentPage*25+offset;
     const drawingPoint=cadRegionWorldPoint(entity.frame,point);
     const active=activeLoopId===loop.id&&activeLocalIndex===index;
     return <div key={`${loop.id}-${index}`} data-region-loop-id={loop.id} data-region-vertex-index={index}
      data-region-vertex-active={active||undefined} aria-current={active?'true':undefined}
      style={active?{background:'#e1eef9',outline:'1px solid #137cbd'}:undefined}>
      <strong>{t('\u9876\u70b9','Vertex')} {index+1}</strong>
      <CadDrawingLengthField owner={document} unit={unit} disabled={!editable} label={`${t('\u9876\u70b9','Vertex')} ${index+1} X`} value={drawingPoint[0]} onCommit={value=>updateVertex(index,0,value)}/>
      <CadDrawingLengthField owner={document} unit={unit} disabled={!editable} label={`${t('\u9876\u70b9','Vertex')} ${index+1} Y`} value={drawingPoint[1]} onCommit={value=>updateVertex(index,1,value)}/>
      <CadDrawingAngleField owner={document} disabled={!editable} label={`${t('\u5c40\u90e8\u8fb9\u626b\u89d2','Local edge sweep')} ${index+1}`} value={4*Math.atan(loop.bulges[index]??0)} onCommit={angle=>{
       if(!Number.isFinite(angle)||Math.abs(angle)>=2*Math.PI)return false;
       return update({...entity,loops:entity.loops.map(item=>item.id===loop.id?{...item,bulges:item.bulges.map((bulge,i)=>i===index?Math.tan(angle/4):bulge)}:item)});
      }}/>
     </div>;
    })}
   </>}
   </details>
  </>}
 </section>;
}
