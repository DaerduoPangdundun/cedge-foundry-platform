import type {CadDrawingBoundaryReport} from './cadDrawingBoundaryTypes';
export type CadDrawingBoundaryCsvOptions={displayUnit?:'m'|'cm'|'mm';locale?:string};
function cell(value:string|number){let text=String(value);if(typeof value==='string'&&/^[\s\u0000-\u001f]*[=+\-@]/u.test(text))text="'"+text;return '"'+text.replace(/"/gu,'""')+'"';}
/** Complete analytic report, raw metres plus explicit display values, safe for Excel UTF-8. */
export function cadDrawingBoundaryCsv(report:CadDrawingBoundaryReport,{displayUnit:unit='m',locale}:CadDrawingBoundaryCsvOptions={}):string{
 const zh=locale?.startsWith('zh')??false,t=(cn:string,en:string)=>zh?cn:en;
 const factor=unit==='mm'?1000:unit==='cm'?100:1;
 const rows:(string|number)[][]=[['Mixed analytic boundary analysis','Read-only assembly; no persistent merge, welding or curve tessellation. Explicit nesting, not union or professional BoQ.'],['Scope',report.scope],['Include hidden',String(report.includeHidden)],['Excluded hidden entities',report.excludedHiddenCount],['Origin world coordinates (m)',...report.originMetres],['Maximum endpoint residual (m)',report.maxEndpointResidual],['Residual meaning','Numerical calculation residual only; no gap filling or user tolerance.'],['Metric','Raw value','Raw unit','Display value','Display unit']];
 for(const [name,value] of [['Net area',report.netArea],['Positive area',report.positiveArea],['Hole deduction',report.holeArea]] as const)rows.push([name,value,'m2',value*factor*factor,unit+'2']);
 rows.push(['Boundary length',report.boundaryLength,'m',report.boundaryLength*factor,unit],['Outer contours',report.rootCount],['Holes',report.holeCount],['Islands',report.islandCount]);
 if(report.sourceCopy)rows.push(['Measurement basis','Current editable copy, not professional quantities from the original drawing.'],['Source file',report.sourceCopy.fileName],['Source SHA-256',report.sourceCopy.sourceSha256],['Unit policy SHA-256',report.sourceCopy.unitPolicySha256]);
 if(report.sourceCopy?.geometryQuality?.reconstructedSourceRegionEntities){
  const quality=report.sourceCopy.geometryQuality;
  rows.push([t('副本创建时解析重建填充数','Analytically reconstructed source regions at copy creation'),quality.reconstructedSourceRegionEntities!],
   [t('创建时边界最大位置误差上界（米）','Creation-time boundary position error bound (m)'),quality.sourceRegionMaxDeviationMetres!],
   [t('解析重建说明','Analytic reconstruction note'),t('源边界（含圆弧与 LINE 端点连接）已进行有界重建。当前面积和长度取自可编辑几何，来源记录为创建时快照。','Source boundaries, including circular arcs and LINE endpoint joins, were reconstructed with bounded position error. Current areas and lengths use the editable geometry. Provenance records the creation-time snapshot.')]);
 }
 if(report.sourceCopy?.geometryQuality){const quality=report.sourceCopy.geometryQuality;rows.push([t('副本创建时精确源路径数','Exact source paths at copy creation'),quality.exactSourcePathEntities],[t('副本创建时采样折线数','Sampled polylines at copy creation'),quality.sampledPolylineEntities],[t('副本创建时跳过的源叶节点数','Skipped source leaves at copy creation'),quality.skippedSourceLeaves],[t('精度快照说明','Geometry quality snapshot note'),t('创建时快照；不会随编辑或当前统计范围重新计算。','Creation-time snapshot; not recomputed after edits or for the current report scope.')]);if(quality.sampledPolylineEntities>0)rows.push([t('采样近似警告','Sampling approximation warning'),t('副本包含由采样折线创建的几何；长度和面积可能近似，不能据此宣称原图解析精度。','The copy includes geometry created from sampled polylines. Lengths and areas may be approximate; this does not establish analytic accuracy for the original drawing.')]);}
 rows.push(['Contour ID','Role','Depth','Parent contour ID','Sign','Signed area (m2)','Area (m2)','Perimeter (m)',`Area (${unit}2)`,`Perimeter (${unit})`,'Source entity IDs','Source references','Analytic segments']);
 for(const contour of report.contours)rows.push([contour.id,contour.role,contour.depth,contour.parentId??'',contour.sign,contour.signedArea,contour.area,contour.perimeter,contour.area*factor*factor,contour.perimeter*factor,JSON.stringify(contour.entityIds),JSON.stringify(contour.sourceRefs),JSON.stringify(contour.segments)]);
 return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
