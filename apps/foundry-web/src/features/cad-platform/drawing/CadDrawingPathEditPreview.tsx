import {CadDrawingSplineSvg} from './CadDrawingSplineSvg';
import {CadDrawingEllipseSvg} from './CadDrawingEllipseSvg';
import {cadDrawingEllipseClosed,cadDrawingEllipsePoint} from './cadDrawingEllipse';
﻿import type {CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingEntityPath,type CadDrawingPath} from './cadDrawingGeometry';
import {CAD_DRAWING_PATH_MITER_LIMIT,cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingArcPoint} from './cadDrawingArc';
export type CadDrawingPathEditPreviewProps={entities:readonly CadDrawingEntity[];screen:(point:Point)=>Point;pathData:(path:CadDrawingPath)=>string;locale?:string};
/** Direction markers use actual first-edge geometry, never display tessellation.
 * Three aggregated paths keep the overlay independent of per-vertex DOM size. */
export function CadDrawingPathEditPreview({entities,screen,pathData,locale='zh-CN'}:CadDrawingPathEditPreviewProps){
 const outlines:string[]=[],starts:string[]=[],arrows:string[]=[],wideOutlines=new Map<number,string[]>();
 const origin=screen([0,0]),unit=screen([0,1]),zoom=Math.hypot(unit[0]-origin[0],unit[1]-origin[1]);
 for(const entity of entities){
  if(entity.kind==='region'||entity.kind==='spline')continue;
  const outline=entity.kind==='ellipse'?'':pathData(cadDrawingEntityPath(entity)),width=entity.kind==='path'?entity.constantWidth??0:0;
  if(width>0){const group=wideOutlines.get(width);if(group)group.push(outline);else wideOutlines.set(width,[outline]);}else outlines.push(outline);
  let start:Point,anchor:Point,tangent:Point;
  if(entity.kind==='circle'||entity.kind==='point'||entity.kind==='text'||entity.kind==='ellipse'&&cadDrawingEllipseClosed(entity))continue; // A standalone circle has no authored path start or direction.
  if(entity.kind==='ellipse'){
   start=cadDrawingEllipsePoint(entity,0);anchor=cadDrawingEllipsePoint(entity,.35);
   const angle=entity.startAngle+entity.sweepAngle*.35,sign=Math.sign(entity.sweepAngle),sin=Math.sin(angle),cos=Math.cos(angle);
   tangent=[(-sin*entity.frame.xAxis[0]+cos*entity.frame.yAxis[0])*sign,(-sin*entity.frame.xAxis[1]+cos*entity.frame.yAxis[1])*sign];
  }else if(entity.kind==='arc'){
   start=cadDrawingArcPoint(entity,0);anchor=cadDrawingArcPoint(entity,.35);const angle=entity.startAngle+entity.sweepAngle*.35,sign=Math.sign(entity.sweepAngle);tangent=[-Math.sin(angle)*sign,Math.cos(angle)*sign];
  }else{
   start=entity.kind==='line'?entity.start:entity.points[0]!;
   const end=entity.kind==='line'?entity.end:entity.points[1]!,edge=entity.kind==='path'?cadDrawingPathEdge(entity,0):undefined;
   if(edge?.arc){anchor=cadDrawingArcPoint(edge.arc,.35);const angle=edge.arc.startAngle+edge.arc.sweepAngle*.35,sign=Math.sign(edge.arc.sweepAngle);tangent=[-Math.sin(angle)*sign,Math.cos(angle)*sign];}
   else {anchor=[start[0]+(end[0]-start[0])*.35,start[1]+(end[1]-start[1])*.35];const length=Math.hypot(end[0]-start[0],end[1]-start[1]);tangent=[(end[0]-start[0])/length,(end[1]-start[1])/length];}
  }
  const [sx,sy]=screen(start);starts.push(`M${sx-4},${sy}A4,4 0 1 0 ${sx+4},${sy}A4,4 0 1 0 ${sx-4},${sy}Z`);
  const [x,y]=screen(anchor),ahead=screen([anchor[0]+tangent[0],anchor[1]+tangent[1]]),dx=ahead[0]-x,dy=ahead[1]-y,length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length===0)continue;
  const ux=dx/length,uy=dy/length,tx=x+8*ux,ty=y+8*uy;
  arrows.push(`M${x-8*ux},${y-8*uy}L${tx},${ty}M${tx-6*ux-4*uy},${ty-6*uy+4*ux}L${tx},${ty}L${tx-6*ux+4*uy},${ty-6*uy-4*ux}`);
 }
 return <g data-testid="cad-drawing-path-edit-preview" data-preview-entity-count={entities.length} data-preview-direction-count={arrows.length} pointerEvents="none" aria-label={locale.startsWith('zh')?'路径编辑方向预览':'Path editing direction preview'}>
  {entities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'spline'}>=>entity.kind==='spline').map(entity=><CadDrawingSplineSvg key={entity.id} entity={entity} screen={screen} zoom={zoom} color="#137cbd" strokeWidth={2} preview locale={locale}/>)}
  {entities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'ellipse'}>=>entity.kind==='ellipse').map(entity=><CadDrawingEllipseSvg key={entity.id} data-path-edit-ellipse-id={entity.id} entity={entity} screen={screen} zoom={zoom} color="#137cbd" strokeWidth={2} preview locale={locale}/>)}
  <path data-path-edit-outlines d={outlines.join(' ')} fill="none" stroke="#137cbd" strokeWidth={2} strokeDasharray="6 3"/>
  {[...wideOutlines].map(([width,paths])=><path key={width} data-path-edit-wide-outlines data-constant-width={width} d={paths.join(' ')} fill="none" stroke="#137cbd" strokeWidth={width*zoom} strokeLinecap="butt" strokeLinejoin="miter" strokeMiterlimit={CAD_DRAWING_PATH_MITER_LIMIT} strokeDasharray="6 3"/>)}
  <path data-path-edit-starts d={starts.join(' ')} fill="#ffffff" stroke="#137cbd" strokeWidth={2}/>
  <path data-path-edit-arrows d={arrows.join(' ')} fill="none" stroke="#137cbd" strokeWidth={2}/>
 </g>;
}
