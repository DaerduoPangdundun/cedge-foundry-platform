import {cadDrawingSplineWorldArea} from './cadDrawingSplineArea';
import type {CadDrawingBulgeSourceReconstruction} from './cadDrawingBulgeSourceReconstruction';
import {cadDrawingSplineWorldLength} from './cadDrawingSplineLength';
import {cadDrawingEllipseClosed, cadDrawingEllipseWorldLength, cadDrawingEllipseWorldArea} from './cadDrawingEllipse';
import {cadDrawingRegionAnalyze} from './cadDrawingRegion';
import {cadValidateDrawingDocument, type CadDrawingDocument, type CadDrawingEntity, type CadDrawingSourceRef, type CadDrawingSourceGeometryQuality} from './cadDrawingDocument';
import {cadDrawingQuantity} from './cadDrawingGeometry';

export type CadDrawingQuantityScope='all'|'selection';
export type CadDrawingQuantityUnit='m'|'cm'|'mm';
export type CadDrawingFilledQuantity={
 filledRegionCount?:number;filledArea?:number;filledBoundaryLength?:number|null;
 filledBoundaryLengthMethod?:string;filledBoundaryLengthErrorEstimate?:number;filledBoundaryLengthReason?:string;
};
export type CadDrawingQuantityValues = {length: number | null; perimeter: number | null; area: number | null};
export type CadDrawingCurveMeasurement = {
 lengthMethod?: string; lengthReason?: string; lengthErrorEstimate?: number;
 areaMethod?: string; areaReason?: string; areaErrorEstimate?: number;
};
export type CadDrawingQuantityTotals=CadDrawingFilledQuantity&CadDrawingQuantityValues&CadDrawingCurveMeasurement&{entityCount:number;closedCount:number};
type RegionSourceReconstruction=NonNullable<Extract<CadDrawingEntity,{kind:'region'}>['sourceReconstruction']>;
export type CadDrawingQuantityEntityRow=CadDrawingQuantityValues&CadDrawingCurveMeasurement&CadDrawingFilledQuantity&{id:string;layerId:string;layerName:string;kind:CadDrawingEntity['kind'];closed:boolean;visible:boolean;locked:boolean;sourceHandle?:string;sourceInstanceKey?:string;sourceRefs?:CadDrawingSourceRef[];sourceReconstruction?:RegionSourceReconstruction|CadDrawingBulgeSourceReconstruction};
export type CadDrawingQuantityLayerRow=CadDrawingQuantityTotals&{id:string;name:string;visible:boolean;locked:boolean};
export type CadDrawingQuantityReportData={scope:CadDrawingQuantityScope;includeHidden:boolean;excludedHiddenCount:number;missingSelectionIds:string[];entities:CadDrawingQuantityEntityRow[];layers:CadDrawingQuantityLayerRow[];totals:CadDrawingQuantityTotals;sourceCopy?:{fileName:string;sourceSha256:string;unitPolicySha256:string;originMetres:[number,number,number];geometryQuality?:CadDrawingSourceGeometryQuality}};
type ReportOptions={scope?:CadDrawingQuantityScope;selectedIds?:readonly string[];includeHidden?:boolean};
type Measurements=CadDrawingQuantityValues&CadDrawingCurveMeasurement&CadDrawingFilledQuantity;
const emptyTotals=():CadDrawingQuantityTotals=>({entityCount:0,closedCount:0,length:0,perimeter:0,area:0});
function add(total:CadDrawingQuantityTotals,row:CadDrawingQuantityEntityRow){
 const previousLength = total.length, previousArea = total.area;
 total.entityCount++;
 if (row.closed) total.closedCount++;
 if(row.areaErrorEstimate!==undefined)total.areaErrorEstimate=(total.areaErrorEstimate??0)+row.areaErrorEstimate;
 total.length = total.length === null || row.length === null ? null : total.length + row.length;
 total.perimeter = total.perimeter === null || row.perimeter === null ? null : total.perimeter + row.perimeter;
 if (row.closed) total.area = total.area === null || row.area === null ? null : total.area + row.area;
 if (row.lengthMethod !== undefined || total.lengthMethod !== undefined && row.length !== 0) {
  const before = total.lengthMethod ?? (previousLength !== null && previousLength > 0 ? 'analytic-supported-geometry-v1' : undefined);
  const method = row.lengthMethod ?? 'analytic-supported-geometry-v1';
  total.lengthMethod = before === undefined || before === method ? method : 'mixed';
  if (row.lengthReason !== undefined) total.lengthReason = row.lengthReason;
  if (row.lengthErrorEstimate !== undefined) total.lengthErrorEstimate = (total.lengthErrorEstimate ?? 0) + row.lengthErrorEstimate;
 }
 if (row.closed && (row.areaMethod !== undefined || total.areaMethod !== undefined && row.area !== 0)) {
  const before = total.areaMethod ?? (previousArea !== null && previousArea > 0 ? 'analytic-supported-geometry-v1' : undefined);
  const method = row.areaMethod ?? 'analytic-supported-geometry-v1';
  total.areaMethod = before === undefined || before === method ? method : 'mixed';
  if (row.areaReason !== undefined) total.areaReason = row.areaReason;
 }
 if(row.filledArea!==undefined){
  const previous=total.filledRegionCount??0;
  total.filledRegionCount=previous+1;
  total.filledArea=(total.filledArea??0)+row.filledArea;
  total.filledBoundaryLength=previous===0?row.filledBoundaryLength??null:total.filledBoundaryLength===null||row.filledBoundaryLength===null?null:(total.filledBoundaryLength??0)+(row.filledBoundaryLength??0);
  total.filledBoundaryLengthMethod=previous===0?row.filledBoundaryLengthMethod:total.filledBoundaryLengthMethod===row.filledBoundaryLengthMethod?total.filledBoundaryLengthMethod:'mixed';
  if(row.filledBoundaryLengthErrorEstimate!==undefined)total.filledBoundaryLengthErrorEstimate=(total.filledBoundaryLengthErrorEstimate??0)+row.filledBoundaryLengthErrorEstimate;
  if(row.filledBoundaryLengthReason!==undefined)total.filledBoundaryLengthReason=row.filledBoundaryLengthReason;
 }
}
function curveQuantity(entity: CadDrawingEntity): CadDrawingQuantityValues & CadDrawingCurveMeasurement {
 if(entity.kind==='spline'){
  const length=cadDrawingSplineWorldLength(entity),area=entity.closed?cadDrawingSplineWorldArea(entity):null;
  return {length:length.value,perimeter:entity.closed?length.value:0,area:area?.value??null,lengthMethod:length.method,
   ...(length.reason!==undefined?{lengthReason:length.reason}:{}),...(length.errorEstimate!==undefined?{lengthErrorEstimate:length.errorEstimate}:{}),
   areaMethod:area?.method??'open_curve',...(area?.reason!==undefined?{areaReason:area.reason}:{}),...(area?.errorEstimate!==undefined?{areaErrorEstimate:area.errorEstimate}:{})};
 }
 if (entity.kind !== 'ellipse') return cadDrawingQuantity(entity);
 const length = cadDrawingEllipseWorldLength(entity), area = cadDrawingEllipseWorldArea(entity);
 return {
  length: length.value, perimeter: cadDrawingEllipseClosed(entity) ? length.value : 0, area: area.value,
  lengthMethod: length.method, ...(length.reason !== undefined ? {lengthReason: length.reason} : {}),
  ...(length.errorEstimate !== undefined ? {lengthErrorEstimate: length.errorEstimate} : {}),
  areaMethod: area.method, ...(area.reason !== undefined ? {areaReason: area.reason} : {}),
 };
}
function filledQuantity(entity:CadDrawingEntity):CadDrawingFilledQuantity{
 if(entity.kind!=='region')return {};
 const value=cadDrawingRegionAnalyze(entity),length=value.filledBoundaryLength;
 return {filledRegionCount:1,filledArea:value.filledArea,filledBoundaryLength:length.value,filledBoundaryLengthMethod:length.method,
  ...(length.errorEstimate!==undefined?{filledBoundaryLengthErrorEstimate:length.errorEstimate}:{}),
  ...(length.reason!==undefined?{filledBoundaryLengthReason:length.reason}:{})};
}
/** Reuse measurement values across reports of the same validated drawing snapshot. */
export function createCadDrawingQuantityReader(document:CadDrawingDocument){
 const doc=cadValidateDrawingDocument(document);
 const orderById=new Map(doc.entities.map((entity,order)=>[entity.id,order]));
 const layerMap=new Map(doc.layers.map(layer=>[layer.id,layer]));
 const quantities=new Map<string,Measurements>();

 return function report(options:ReportOptions={}):CadDrawingQuantityReportData{
  const scope=options.scope??'all',includeHidden=options.includeHidden??false;
  const missingSelectionIds:string[]=[], selectedOrders:number[]=[];
  if(scope==='selection'){
   for(const id of new Set(options.selectedIds)){
    const order=orderById.get(id);
    if(order===undefined)missingSelectionIds.push(id);
    else selectedOrders.push(order);
   }
   selectedOrders.sort((a,b)=>a-b);
  }
  const candidates=scope==='all'?doc.entities:selectedOrders.map(order=>doc.entities[order]!);
  const entities:CadDrawingQuantityEntityRow[]=[],totals=emptyTotals(),byLayer=new Map<string,CadDrawingQuantityLayerRow>();
  let excludedHiddenCount=0;
  for(const entity of candidates){
   const layer=layerMap.get(entity.layerId)!;
   if(!includeHidden&&!layer.visible){excludedHiddenCount++;continue;}
   let measurement=quantities.get(entity.id);
   if(!measurement){
    measurement={...curveQuantity(entity),...filledQuantity(entity)};
    quantities.set(entity.id,measurement);
   }
   const row:CadDrawingQuantityEntityRow={
    id:entity.id,layerId:layer.id,layerName:layer.name,kind:entity.kind,visible:layer.visible,locked:layer.locked,
    closed:entity.kind==='spline'?entity.closed:entity.kind==='ellipse'?cadDrawingEllipseClosed(entity):entity.kind==='circle'||(entity.kind==='polyline'||entity.kind==='path')&&entity.closed,
    ...(entity.sourceRef?{sourceHandle:entity.sourceRef.handle,sourceInstanceKey:entity.sourceRef.sourceInstanceKey}:{}),
    ...(entity.sourceRefs?{sourceRefs:entity.sourceRefs.map(ref=>({...ref,primitivePath:[...ref.primitivePath]}))}:{}),
    ...measurement,
   };
   if(entity.kind==='region'&&entity.sourceReconstruction){
    row.sourceReconstruction=structuredClone(entity.sourceReconstruction);
   }else if(entity.kind==='spline'&&entity.sourceReconstruction?.kind==='source-bulge-reconstruction'){
    row.sourceReconstruction=structuredClone(entity.sourceReconstruction);
   }
   entities.push(row);
   add(totals,row);
   let layerTotal=byLayer.get(layer.id);
   if(!layerTotal){
    layerTotal={id:layer.id,name:layer.name,visible:layer.visible,locked:layer.locked,...emptyTotals()};
    byLayer.set(layer.id,layerTotal);
   }
   add(layerTotal,row);
  }
  return {scope,includeHidden,excludedHiddenCount,missingSelectionIds,entities,
   layers:doc.layers.flatMap(layer=>{const row=byLayer.get(layer.id);return row?[row]:[];}),totals,
   ...(doc.sourceCopy?{sourceCopy:{
    ...(doc.sourceCopy.geometryQuality?{geometryQuality:{...doc.sourceCopy.geometryQuality}}:{}),
    fileName:doc.sourceCopy.source.fileName,sourceSha256:doc.sourceCopy.source.sourceSha256,
    unitPolicySha256:doc.sourceCopy.source.unitPolicySha256,originMetres:[...(doc.originMetres??[0,0,0])] as [number,number,number],
   }}:{}),
  };
 };
}

/** Pure geometric inventory, including locked layers. Each closed contour contributes its own winding area. */
export function cadDrawingQuantityReport(document:CadDrawingDocument,options?:ReportOptions):CadDrawingQuantityReportData{
 return createCadDrawingQuantityReader(document)(options);
}
export function cadDrawingQuantityDisplay(quantity:CadDrawingQuantityValues,unit:CadDrawingQuantityUnit){const factor=unit==='mm'?1000:unit==='cm'?100:1;return{length:quantity.length===null?null:quantity.length*factor,perimeter:quantity.perimeter===null?null:quantity.perimeter*factor,area:quantity.area===null?null:quantity.area*factor*factor};}
export function cadDrawingFilledQuantityDisplay(quantity:CadDrawingFilledQuantity,unit:CadDrawingQuantityUnit):CadDrawingFilledQuantity{
 const factor=unit==='mm'?1000:unit==='cm'?100:1;
 return {...quantity,
  ...(quantity.filledArea!==undefined?{filledArea:quantity.filledArea*factor*factor}:{}),
  ...(quantity.filledBoundaryLength!==undefined?{filledBoundaryLength:quantity.filledBoundaryLength===null?null:quantity.filledBoundaryLength*factor}:{}),
  ...(quantity.filledBoundaryLengthErrorEstimate!==undefined?{filledBoundaryLengthErrorEstimate:quantity.filledBoundaryLengthErrorEstimate*factor}:{})};
}
function cell(value:string|number){let text=String(value);if(typeof value==='string'&&/^[\s\u0000-\u001f]*[=+\-@]/u.test(text))text="'"+text;return '"'+text.replace(/"/gu,'""')+'"';}
/** BOM + CRLF, unit-tagged ungrouped numbers, and spreadsheet-safe text cells. */
export function cadDrawingQuantityReportCsv(report:CadDrawingQuantityReportData,options:{displayUnit?:CadDrawingQuantityUnit;locale?:string}={}):string{
 const unit=options.displayUnit??'m',zh=options.locale?.startsWith('zh')??false,t=(cn:string,en:string)=>zh?cn:en;
 const rows:Array<Array<string|number>>=[[t('行类型','Row type'),t('标识','ID'),t('图层','Layer'),t('图元类型','Entity kind'),t('图元数','Entity count'),t('封闭图元数','Closed count'),`${t('长度','Length')} (${unit})`,`${t('周长','Perimeter')} (${unit})`,`${t('代数面积','Algebraic area')} (${unit}2)`,t('图层可见','Layer visible'),t('图层锁定','Layer locked'),t('统计范围','Scope'),t('含隐藏图层','Include hidden')]];
 const multipleSources=report.entities.some(entity=>entity.sourceRefs!==undefined);
 const provenanceColumns=!!report.sourceCopy||multipleSources||report.entities.some(entity=>entity.sourceHandle!==undefined);
 if(provenanceColumns)rows[0]!.push(t('原图图元标识','Source handle'),t('原图实例标识','Source instance key'));
 if(multipleSources)rows[0]!.push(t('来源图元记录','Source entity references'));
 const filledColumns=(report.totals.filledRegionCount??0)>0;
 if(filledColumns)rows[0]!.push(t('填充区域数','Filled regions'),`${t('填充区域面积','Filled region area')} (${unit}2)`,`${t('填充边界长度','Filled boundary length')} (${unit})`,t('边界长度方法','Boundary length method'),`${t('长度数值误差估计（米）','Numerical integration error estimate (m)')} (${unit})`,t('边界长度状态','Boundary length status'));
 const curveColumns=report.entities.some(entity=>entity.kind==='ellipse'||entity.kind==='spline');
 if(curveColumns)rows[0]!.push(t('长度方法','Length method'),t('长度状态','Length status'),t('长度数值误差估计（米）','Numerical integration error estimate (m)'),t('面积方法','Area method'),t('面积状态','Area status'));
 const splineAreaColumns=report.entities.some(entity=>entity.kind==='spline'&&entity.closed);
 if(splineAreaColumns)rows[0]!.push(t('面积数值误差估计 (m2)','Area numerical error estimate (m2)'));
 const append=(kind:string,id:string,layer:string,entityKind:string,count:number,closedCount:number,q:CadDrawingFilledQuantity&CadDrawingQuantityValues&CadDrawingCurveMeasurement,visible:string,locked:string,sourceHandle='',sourceInstanceKey='',sourceRefs?:CadDrawingSourceRef[])=>{const display=cadDrawingQuantityDisplay(q,unit);rows.push([kind,id,layer,entityKind,count,closedCount,display.length??'',display.perimeter??'',display.area??'',visible,locked,report.scope,String(report.includeHidden),...(provenanceColumns?[sourceHandle,sourceInstanceKey]:[]),...(multipleSources?[sourceRefs?JSON.stringify(sourceRefs):'']:[])]);
  if(filledColumns){const fill=cadDrawingFilledQuantityDisplay(q,unit);rows[rows.length-1]!.push(fill.filledRegionCount??'',fill.filledArea??'',fill.filledBoundaryLength??'',fill.filledBoundaryLengthMethod??'',fill.filledBoundaryLengthErrorEstimate??'',fill.filledBoundaryLengthReason??'');}
  if(curveColumns)rows[rows.length-1]!.push(q.lengthMethod??'',q.lengthReason??'',q.lengthErrorEstimate??'',q.areaMethod??'',q.areaReason??'');
  if(splineAreaColumns)rows[rows.length-1]!.push(q.areaErrorEstimate??'');
 };
 append('total','','','',report.totals.entityCount,report.totals.closedCount,report.totals,'','');
 for(const layer of report.layers)append('layer',layer.id,layer.name,'',layer.entityCount,layer.closedCount,layer,String(layer.visible),String(layer.locked));
 for(const entity of report.entities)append('entity',entity.id,entity.layerName,entity.kind==='polyline'?(entity.closed?'closed polyline':'open polyline'):entity.kind,1,entity.closed?1:0,entity,String(entity.visible),String(entity.locked),entity.sourceHandle,entity.sourceInstanceKey,entity.sourceRefs);
 if(splineAreaColumns)rows.push([t('样条面积说明','Spline area note'),t('闭合样条面积为有向积分的绝对值。自交采用代数面积。数值误差估计反映积分细分差异。','Closed spline area is the absolute signed integral. Self-intersections use algebraic area. Error estimates describe numerical quadrature discrepancy.')]);
 for(const entity of report.entities)if(entity.sourceReconstruction)rows.push([(entity.kind==='spline'?t('样条创建时圆弧重建','Spline source-arc reconstruction at creation'):t('填充区域创建时边界重建','Region boundary reconstruction at creation')),entity.id,JSON.stringify(entity.sourceReconstruction)]);
 if(filledColumns)rows.push([t('说明','Note'),t('每个填充区域按其样式计算孔洞净域，多个区域独立求和。','Each filled region accounts for holes according to its hatch style. Independent regions are summed.')]);
 rows.push([t('说明','Note'),t('面积按每个闭合轮廓的绝对代数面积相加；自交按绕向计算，重叠不去重，嵌套不自动识别孔。','Area sums absolute algebraic contour areas; self-intersections use winding area, overlaps are not unioned, and nesting does not infer holes.')]);
 rows.push([t('排除的隐藏图元','Excluded hidden entities'),report.excludedHiddenCount]);
 if(report.sourceCopy){const source=report.sourceCopy;rows.push([t('统计依据','Measurement basis'),t('基于当前可编辑副本，非原图专业工程量。','Based on the current editable copy; not professional quantities from the original drawing.')],[t('源文件','Source file'),source.fileName],['Source SHA-256',source.sourceSha256],['Unit policy SHA-256',source.unitPolicySha256],[t('原点世界坐标（米）','Origin world coordinates (m)'),...source.originMetres]);}
 if(report.sourceCopy?.geometryQuality?.exactSourceRegionEntities!==undefined)rows.push([t('副本创建时精确源填充区域数','Exact source regions at copy creation'),report.sourceCopy.geometryQuality.exactSourceRegionEntities]);
 if(report.sourceCopy?.geometryQuality?.reconstructedSourceSplineEntities)rows.push([t('副本创建时重建样条数','Reconstructed source splines at copy creation'),report.sourceCopy.geometryQuality.reconstructedSourceSplineEntities],[t('样条重建说明','Spline reconstruction note'),t('从源拟合点或圆弧路径重建，当前量测采用可编辑曲线。','Reconstructed from source fit points or circular-arc edges. Measurements use the editable curve.')]);
 if(report.sourceCopy?.geometryQuality?.reconstructedSourceRegionEntities){
  const quality=report.sourceCopy.geometryQuality;
  rows.push([t('副本创建时解析重建填充数','Analytically reconstructed source regions at copy creation'),quality.reconstructedSourceRegionEntities!],
   [t('创建时边界最大位置误差上界（米）','Creation-time boundary position error bound (m)'),quality.sourceRegionMaxDeviationMetres!],
   [t('解析重建说明','Analytic reconstruction note'),t('源边界（含圆弧与 LINE 端点连接）已进行有界重建。当前面积和长度取自可编辑几何，来源记录为创建时快照。','Source boundaries, including circular arcs and LINE endpoint joins, were reconstructed with bounded position error. Current areas and lengths use the editable geometry. Provenance records the creation-time snapshot.')]);
 }
 if(report.sourceCopy?.geometryQuality){const quality=report.sourceCopy.geometryQuality;rows.push([t('副本创建时精确源路径数','Exact source paths at copy creation'),quality.exactSourcePathEntities],[t('副本创建时采样折线数','Sampled polylines at copy creation'),quality.sampledPolylineEntities],[t('副本创建时跳过的源叶节点数','Skipped source leaves at copy creation'),quality.skippedSourceLeaves],[t('精度快照说明','Geometry quality snapshot note'),t('创建时快照；不会随编辑或当前统计范围重新计算。','Creation-time snapshot; not recomputed after edits or for the current report scope.')]);if(quality.sampledPolylineEntities>0)rows.push([t('采样近似警告','Sampling approximation warning'),t('副本包含由采样折线创建的几何；长度和面积可能近似，不能据此宣称原图解析精度。','The copy includes geometry created from sampled polylines. Lengths and areas may be approximate; this does not establish analytic accuracy for the original drawing.')]);}
 return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
