import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button, ButtonGroup, Checkbox, HTMLSelect, HTMLTable} from '@blueprintjs/core';
import {useMemo, useState} from 'react';
import type {CadDrawingDocument} from './cadDrawingDocument';
import {cadDrawingFilledQuantityDisplay,cadDrawingQuantityDisplay,createCadDrawingQuantityReader,cadDrawingQuantityReportCsv,type CadDrawingFilledQuantity,type CadDrawingQuantityScope,type CadDrawingQuantityUnit} from './cadDrawingQuantityReport';

type QuantityEntityNavigation={locate:(id:string)=>void;hiddenIds:ReadonlySet<string>;disabled:boolean};

export type CadDrawingQuantityReportProps={document:CadDrawingDocument;selectedIds?:readonly string[];locale?:string;onClose?:()=>void;embedded?:boolean;docked?:boolean;initialScope?:CadDrawingQuantityScope;navigation?:QuantityEntityNavigation;onExport?:(csv:string,filename:string)=>void};
export function CadDrawingQuantityReport({document,selectedIds=[],locale='zh-CN',onClose,onExport,embedded=false,docked=false,navigation,initialScope='all'}:CadDrawingQuantityReportProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [scope,setScope]=useState<CadDrawingQuantityScope>(initialScope),[includeHidden,setIncludeHidden]=useState(false),[unit,setUnit]=useState<CadDrawingQuantityUnit>(document.displayUnit??'m');
 const selectionKey=JSON.stringify(selectedIds);
 const quantitySelectionKey=scope==='selection'?selectionKey:'';
 const readQuantities=useMemo(()=>createCadDrawingQuantityReader(document),[document]);
 const report=useMemo(()=>readQuantities({scope,selectedIds,includeHidden}),[readQuantities,scope,quantitySelectionKey,includeHidden]);
 const [group,setGroup]=useState<'entities'|'layers'>('entities');
 const selected=new Set(selectedIds);
 const entityLabels=useMemo(()=>new Map(document.entities.map((entity,index)=>[entity.id,{name:entity.name,number:index+1}])),[document.entities]);
 const format=(value:number|null)=>value===null?'—':cadDrawingFormatNumber(value,locale);
 const filterKey=JSON.stringify([scope,includeHidden,selectionKey]);
 const [entityPage,setEntityPage]=useState({document,filterKey,index:0}),[layerPage,setLayerPage]=useState({document,filterKey,index:0});
 const page=(state:typeof entityPage,count:number,fallback=0)=>state.document===document&&state.filterKey===filterKey?Math.min(state.index,Math.max(0,Math.ceil(count/50)-1)):fallback;
 const selectedId=docked&&selectedIds.length===1?selectedIds[0]:undefined;
 const selectedIndex=useMemo(()=>selectedId===undefined?-1:report.entities.findIndex(entity=>entity.id===selectedId),[report.entities,selectedId]);
 const currentEntityPage=page(entityPage,report.entities.length,Math.max(0,Math.floor(selectedIndex/50))),currentLayerPage=page(layerPage,report.layers.length);
 const entities=report.entities.slice(currentEntityPage*50,(currentEntityPage+1)*50),layers=report.layers.slice(currentLayerPage*50,(currentLayerPage+1)*50);
 const pages=(kind:'entities'|'layers',count:number,index:number)=>count>50?<nav aria-label={kind==='entities'?t('\u56fe\u5143\u91cf\u6d4b\u5206\u9875','Entity quantity pages'):t('\u56fe\u5c42\u91cf\u6d4b\u5206\u9875','Layer quantity pages')} style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><Button small minimal icon="chevron-left" aria-label={kind==='entities'?t('\u4e0a\u4e00\u9875\u56fe\u5143\u91cf\u6d4b','Previous quantity entities'):t('\u4e0a\u4e00\u9875\u56fe\u5c42\u91cf\u6d4b','Previous quantity layers')} disabled={index===0} onClick={()=>{(kind==='entities'?setEntityPage:setLayerPage)({document,filterKey,index:index-1});}}/><span>{index*50+1}–{Math.min((index+1)*50,count)} / {count} · {t('\u7b2c','Page')} {index+1} / {Math.ceil(count/50)}</span><Button small minimal icon="chevron-right" aria-label={kind==='entities'?t('\u4e0b\u4e00\u9875\u56fe\u5143\u91cf\u6d4b','Next quantity entities'):t('\u4e0b\u4e00\u9875\u56fe\u5c42\u91cf\u6d4b','Next quantity layers')} disabled={(index+1)*50>=count} onClick={()=>{(kind==='entities'?setEntityPage:setLayerPage)({document,filterKey,index:index+1});}}/></nav>:null;
 const sourceLabel=(entity:typeof report.entities[number],index:number)=>{const total=(entity.sourceHandle?1:0)+(entity.sourceRefs?.length??0),handles=entity.sourceHandle?[entity.sourceHandle]:[];for(let i=0;handles.length<20&&i<(entity.sourceRefs?.length??0);i++)handles.push(entity.sourceRefs![i]!.handle);return total?handles.join(', ')+(total>20?` … (+${total-20})`:''):report.sourceCopy?`${t('\u65b0\u589e\u56fe\u5143','New entity')} ${index+1}`:entity.id;};
 const entityKind=(entity:typeof report.entities[number])=>{
  switch(entity.kind){
   case 'spline':return t('样条','Spline');
   case 'ellipse':return entity.closed?t('椭圆','Ellipse'):t('椭圆弧','Elliptic arc');
   case 'region':return t('填充区域','Filled region');
   case 'point':return t('点','Point');
   case 'text':return t('文字','Text');
   case 'circle':return t('圆','Circle');
   case 'arc':return t('圆弧','Arc');
   case 'line':return t('直线','Line');
   case 'path':return t('混合路径','Mixed path');
   case 'polyline':return entity.closed?t('闭合轮廓','Closed contour'):t('连续线','Polyline');
  }
 };
 const locateName=(entity:typeof report.entities[number],index:number)=>{
  const item=entityLabels.get(entity.id);
  return item?.name??`${entityKind(entity)} ${item?.number??index+1}`;
 };
 const total=cadDrawingQuantityDisplay(report.totals,unit);
 const hasFilled=(report.totals.filledRegionCount??0)>0,filledTotal=cadDrawingFilledQuantityDisplay(report.totals,unit);
 const measurementHeaders=<>
  <th>{t('长度','Length')} <span>({unit})</span></th>
  <th>{t('周长','Perimeter')} <span>({unit})</span></th>
  <th>{t('代数面积','Algebraic area')} <span>({unit}²)</span></th>
 </>;
 const filledHeaders=(includeCount:boolean)=><>{includeCount&&<th>{t('填充区域数','Filled regions')}</th>}<th>{t('填充面积','Filled area')} ({unit}²)</th><th>{t('外露边界长度','Exposed boundary length')} ({unit})</th></>;
 const filledCells=(quantity:CadDrawingFilledQuantity,includeCount:boolean)=>{
  const fill=cadDrawingFilledQuantityDisplay(quantity,unit),details=[fill.filledBoundaryLengthMethod,fill.filledBoundaryLengthReason,fill.filledBoundaryLengthErrorEstimate===undefined?undefined:`${t('数值误差估计','Estimated numerical error')} ${format(fill.filledBoundaryLengthErrorEstimate)} ${unit}`].filter(Boolean).join(' · ');
  const numeric={textAlign:'right' as const,fontVariantNumeric:'tabular-nums'};
  return <>{includeCount&&<td style={numeric}>{fill.filledRegionCount??'—'}</td>}<td style={numeric}>{fill.filledArea===undefined?'—':format(fill.filledArea)}</td><td style={numeric} title={details||undefined}>{fill.filledBoundaryLength===undefined?'—':fill.filledBoundaryLength===null?t('暂不可计算','Unavailable'):format(fill.filledBoundaryLength)}</td></>;
 };
 const locateCell=(entity:typeof report.entities[number],index:number)=>{
  if(!navigation)return null;
  const reveal=navigation.hiddenIds.has(entity.id);
  const name=locateName(entity,index);
  const label=`${reveal?t('显示并定位','Show and locate'):t('定位','Locate')} ${name}`;
  return <td className="cad-drawing-quantity-locate"><Button small minimal icon="locate"
    aria-label={label} aria-current={selectedId===entity.id?true:undefined}
    title={!entity.visible?t('显示该图层后可定位','Show this layer to locate its entity'):label}
    disabled={navigation.disabled||!entity.visible} onClick={()=>navigation.locate(entity.id)}/></td>;
 };
 const provenanceDetails=<>
  {report.sourceCopy&&<p style={{margin:0,padding:10,border:'1px solid #cedae7',borderRadius:3,background:'#edf3f9'}}>{t('基于当前可编辑副本，非原图专业工程量。','Based on the current editable copy; not professional quantities from the original drawing.')} {t('源文件','Source file')}: {report.sourceCopy.fileName}<br/>{t('副本原点（世界坐标，米）','Copy origin (world coordinates, metres)')}: ({report.sourceCopy.originMetres.map(value=>format(value)).join(', ')})</p>}
  {report.sourceCopy?.geometryQuality&&<div aria-label={t('副本创建时精度快照','Copy creation geometry quality')} style={{fontSize:12,color:'#627180'}}><p style={{margin:0}}>{t('创建时快照；不会随编辑或当前统计范围重新计算。','Creation-time snapshot; not recomputed after edits or for the current report scope.')}</p><p style={{margin:'4px 0'}}>{t('精确源路径','Exact source paths')}: {report.sourceCopy.geometryQuality.exactSourcePathEntities}{report.sourceCopy.geometryQuality.exactSourceRegionEntities!==undefined&&<> · {t('精确源填充区域','Exact source regions')} · {report.sourceCopy.geometryQuality.exactSourceRegionEntities}</>} · {t('采样折线','Sampled polylines')}: {report.sourceCopy.geometryQuality.sampledPolylineEntities} · {t('跳过的源叶节点','Skipped source leaves')}: {report.sourceCopy.geometryQuality.skippedSourceLeaves}</p>{report.sourceCopy.geometryQuality.reconstructedSourceSplineEntities&&<p role="note" style={{margin:'4px 0'}}>{t('创建时拟合重建样条','Reconstructed source splines at copy creation')} {report.sourceCopy.geometryQuality.reconstructedSourceSplineEntities}. {t('按源文件声明的方法从拟合点重建，当前量测采用可编辑曲线。','Reconstructed from fit points using the source-declared method. Measurements use the editable curve.')}</p>}{report.sourceCopy.geometryQuality.reconstructedSourceRegionEntities&&<p role="note" style={{margin:'4px 0'}}>{t('创建时解析重建填充数','Analytically reconstructed regions at copy creation')} {report.sourceCopy.geometryQuality.reconstructedSourceRegionEntities} · {t('边界位置误差上界（米）','Boundary position error bound (m)')} {report.sourceCopy.geometryQuality.sourceRegionMaxDeviationMetres===undefined?'—':cadDrawingFormatNumber(report.sourceCopy.geometryQuality.sourceRegionMaxDeviationMetres,locale)}. {t('面积和长度基于可编辑副本。','Areas and lengths use the editable copy.')}</p>}{report.sourceCopy.geometryQuality.sampledPolylineEntities>0&&<p role="note" style={{margin:0,color:'#8a5c00'}}>{t('采样近似警告：副本包含由采样折线创建的几何，长度和面积可能近似；不能据此宣称原图解析精度。','Sampling approximation warning: the copy includes geometry created from sampled polylines. Lengths and areas may be approximate; this does not establish analytic accuracy for the original drawing.')}</p>}</div>}
 </>;
 const download=()=>{const csv=cadDrawingQuantityReportCsv(report,{displayUnit:unit,locale}),filename='cad-2d-geometric-quantities.csv';if(onExport){onExport(csv,filename);return;}const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=globalThis.document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),0);};
 return <section className="cad-drawing-quantity-report" data-docked={docked||undefined} aria-label={t('二维几何量统计','2D geometric quantities')}>
  {!embedded&&<div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><strong style={{flex:1}}>{t('二维几何量统计','2D geometric quantities')}</strong>{onClose&&<Button minimal icon="cross" aria-label={t('关闭统计','Close report')} onClick={onClose}/>}</div>}
  {report.sourceCopy&&(docked?<details><summary>{t('副本来源与精度','Copy source and precision')}</summary>{provenanceDetails}</details>:provenanceDetails)}
  <div className="cad-drawing-quantity-controls">
   {docked&&<ButtonGroup aria-label={t('统计分组','Quantity grouping')}>
     <Button small active={group==='entities'} aria-pressed={group==='entities'} text={t('按图元','By entity')} onClick={()=>setGroup('entities')}/>
     <Button small active={group==='layers'} aria-pressed={group==='layers'} text={t('按图层','By layer')} onClick={()=>setGroup('layers')}/>
   </ButtonGroup>}
   <HTMLSelect aria-label={t('统计范围','Report scope')} value={scope} options={[{value:'all',label:t('整图','Entire drawing')},{value:'selection',label:`${t('选择图元','Selected entities')} (${selectedIds.length})`}]} onChange={event=>setScope(event.target.value as CadDrawingQuantityScope)}/>
   <HTMLSelect aria-label={t('统计单位','Report units')} value={unit} options={['m','cm','mm']} onChange={event=>setUnit(event.target.value as CadDrawingQuantityUnit)}/>
   <Checkbox checked={includeHidden} onChange={event=>setIncludeHidden(event.currentTarget.checked)} style={{marginBottom:0}} label={t('包含隐藏图层','Include hidden layers')}/>
   <Button small={docked} icon="download" text={t('导出 CSV','Export CSV')} onClick={download}/>
  </div>
  <p style={{margin:0,color:'#627180',fontSize:12}}>{includeHidden?t('包含可见和隐藏图层；图层锁定状态不影响统计。','Visible and hidden layers are included; layer locking does not exclude geometry.'):t('仅统计可见图层；图层锁定状态不影响统计。','Only visible layers are counted; layer locking does not exclude geometry.')} {report.excludedHiddenCount>0?`${t('已排除隐藏图元','Hidden entities excluded')}: ${report.excludedHiddenCount}`:''}</p>
  <div role="status" className="cad-drawing-quantity-totals">
   <span>{t('图元','Entities')}{docked?' ':': '}<strong>{report.totals.entityCount}</strong></span>
   <span>{t('长度','Length')}{docked?' ':': '}<strong>{format(total.length)} {unit}</strong></span>
   <span>{t('周长','Perimeter')}{docked?' ':': '}<strong>{format(total.perimeter)} {unit}</strong></span>
   <span>{t('代数面积','Algebraic area')}{docked?' ':': '}<strong>{format(total.area)} {unit}²</strong></span>
  </div>
  {hasFilled&&<div role="status" aria-label={t('填充区域计量','Filled region measurements')} style={{display:'flex',gap:18,flexWrap:'wrap'}}><span>{t('填充区域数','Filled regions')} · {filledTotal.filledRegionCount}</span><span>{t('填充面积','Filled area')} · {filledTotal.filledArea===undefined?'—':`${format(filledTotal.filledArea)} ${unit}²`}</span><span title={[filledTotal.filledBoundaryLengthMethod,filledTotal.filledBoundaryLengthReason].filter(Boolean).join(' · ')}>{t('外露边界长度','Exposed boundary length')} · {filledTotal.filledBoundaryLength===undefined?'—':filledTotal.filledBoundaryLength===null?t('暂不可计算','Unavailable'):`${format(filledTotal.filledBoundaryLength)} ${unit}`}</span></div>}
  {report.entities.some(entity=>entity.length===null||entity.kind!=='spline'&&entity.closed&&entity.area===null)&&<p role="status">{t('部分解析曲线超出当前数值量测预算，相关合计显示为不可用。','Some analytic curves exceed the current numerical measurement budget. Their totals are unavailable.')}</p>}
  {report.entities.some(entity=>entity.kind==='spline'&&entity.closed)&&<p role="note">{t('闭合样条使用有向积分绝对值。自交按代数面积。数值误差估计反映积分细分差异。','Closed splines use the absolute signed integral. Self-intersections use algebraic area. Error estimates describe numerical quadrature discrepancy.')}</p>}
  {report.entities.some(entity=>entity.kind==='spline'&&entity.closed&&entity.area===null)&&<p role="status">{t('部分闭合样条面积不可用，请查看对应面积方法与状态。','Some closed spline areas are unavailable. Inspect their area methods and status.')}</p>}
  {!report.entities.length&&<p>{t('当前范围没有符合条件的图元。','No entities match the current scope.')}</p>}
  {report.missingSelectionIds.length>0&&<p>{t('部分所选图元已不存在，未计入统计。','Some selected entities no longer exist and were omitted.')}</p>}
  {(!docked||group==='layers')&&<>{pages('layers',report.layers.length,currentLayerPage)}
  <div style={{overflow:'auto'}}><HTMLTable compact striped style={{width:'100%'}} aria-label={t('按图层统计','Quantities by layer')}><thead><tr><th>{t('图层','Layer')}</th><th>{t('状态','State')}</th><th>{t('图元','Entities')}</th>{measurementHeaders}{hasFilled&&filledHeaders(true)}</tr></thead><tbody>{layers.map(layer=>{const q=cadDrawingQuantityDisplay(layer,unit);return <tr key={layer.id}><td>{layer.name}</td><td>{!layer.visible?t('隐藏','Hidden'):t('可见','Visible')}{layer.locked?` · ${t('锁定','Locked')}`:''}</td><td>{layer.entityCount}</td><td>{format(q.length)}</td><td>{format(q.perimeter)}</td><td>{format(q.area)}</td>{hasFilled&&filledCells(layer,true)}</tr>;})}</tbody></HTMLTable></div></>}
  {(!docked||group==='entities')&&<details open={docked||undefined}><summary hidden={docked}>{t('按图元查看','Inspect individual entities')} ({report.entities.length})</summary>{pages('entities',report.entities.length,currentEntityPage)}<p hidden={docked} style={{margin:'6px 0',fontSize:12,color:'#627180'}}>{t('\u6bcf\u9875\u663e\u793a50\u4e2a\u56fe\u5143\uff0c\u6bcf\u884c\u6700\u591a\u663e\u793a20\u4e2a\u6765\u6e90\u6807\u8bc6\uff1bCSV\u5bfc\u51fa\u5305\u542b\u5f53\u524d\u7edf\u8ba1\u8303\u56f4\u7684\u5168\u90e8\u56fe\u5143\u4e0e\u5b8c\u6574\u6765\u6e90\u3002','50 entities per page and at most 20 source handles per row. CSV exports every entity and complete source references in the current report scope.')}</p><div style={{overflow:'auto'}}><HTMLTable compact striped aria-label={t('图元量测','Entity measurements')} style={{width:'100%'}}><thead><tr>{navigation&&<th scope="col" className="cad-drawing-quantity-locate">{t('定位','Locate')}</th>}<th>{docked?t('对象 / 来源','Object / source'):report.sourceCopy||report.entities.some(entity=>entity.sourceRefs)?t('原图标识 / 图元','Source handle / entity'):'ID'}</th><th>{t('图层','Layer')}</th><th>{t('类型','Kind')}</th>{measurementHeaders}{hasFilled&&filledHeaders(false)}</tr></thead><tbody>{entities.map((entity,rowIndex)=>{const q=cadDrawingQuantityDisplay(entity,unit);return <tr key={entity.id} data-cad-quantity-entity={entity.id} data-selected={selected.has(entity.id)||undefined}>
    {locateCell(entity,currentEntityPage*50+rowIndex)}<td>{docked?<><span>{locateName(entity,currentEntityPage*50+rowIndex)}</span>{(entity.sourceHandle||entity.sourceRefs?.length)?<small className="cad-drawing-quantity-source">{sourceLabel(entity,currentEntityPage*50+rowIndex)}</small>:null}</>:sourceLabel(entity,currentEntityPage*50+rowIndex)}{entity.sourceReconstruction&&<details style={{maxWidth:320,minWidth:0,whiteSpace:'normal'}}>
    <summary>{t('创建时边界重建','Boundary reconstruction at creation')}</summary>
    <dl style={{display:'grid',gridTemplateColumns:'minmax(0, 1fr) minmax(0, 1fr)',gap:'4px 12px',margin:'8px 0',alignItems:'start'}}>
     <dt>{t('重建方法','Reconstruction method')}</dt><dd style={{margin:0,minWidth:0,overflowWrap:'anywhere'}}>{entity.sourceReconstruction.method}</dd>
     <dt>{t('最大世界位移上界（米）','Maximum world displacement bound (m)')}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{cadDrawingFormatNumber(entity.sourceReconstruction.maxDeviationMetres,locale)} m</dd>
     {entity.sourceReconstruction.kind==='source-bulge-reconstruction'?<><dt>{t('源边数 / 贝塞尔分段数','Source edges / Bezier spans')}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{entity.sourceReconstruction.sourceEdgeCount} / {entity.sourceReconstruction.bezierSpanCount}</dd></>:<><dt>{t('LINE 端点连接数','LINE endpoint joins')}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{entity.sourceReconstruction.lineJoins?.length??0}</dd></>}
    </dl>
   </details>}</td><td>{entity.layerName}</td><td>{entityKind(entity)}</td><td>{format(q.length)}</td><td>{format(q.perimeter)}</td><td title={[entity.areaMethod,entity.areaReason,entity.areaErrorEstimate===undefined?undefined:`${t('面积数值误差估计 (m2)','Area numerical error estimate (m2)')} ${format(entity.areaErrorEstimate)}`].filter(Boolean).join(' · ')||undefined}>{format(q.area)}</td>{hasFilled&&filledCells(entity,false)}</tr>;})}</tbody></HTMLTable></div></details>}
  {hasFilled&&<p style={{margin:0,fontSize:12,color:'#627180'}}>{t('每个填充区域按其孤岛样式计算实心域，独立填充区域按对象求和。','Each filled region measures its solid domain using its island style. Independent filled regions are summed by object.')}</p>}
  <p style={{margin:0,fontSize:12,color:'#627180'}}>{t('仅统计通用几何量。面积为各闭合轮廓绝对代数面积之和；自交按绕向计算，重叠不去重，嵌套不自动识别孔。圆保持圆的含义。开放线没有封闭面积。','This report measures generic geometry. Area sums absolute algebraic areas of closed contours; self-intersections use winding area, overlaps are not unioned, and nested contours do not imply holes. A circle remains a circle. Open paths have no enclosed area.')}</p>
 </section>;
}
