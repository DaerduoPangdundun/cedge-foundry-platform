import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingTextLayout} from './cadDrawingText';

type TextEntity=Extract<CadDrawingEntity,{kind:'text'}>;
export function CadDrawingTextSvg({entity,screen,zoom,color}:{entity:TextEntity;screen:(point:CadDrawingPoint)=>CadDrawingPoint;zoom:number;color:string}){
 const anchor=screen(entity.anchor),layout=cadDrawingTextLayout(entity);
 const matrix=[zoom*entity.xAxis[0],-zoom*entity.xAxis[1],-zoom*entity.yAxis[0],zoom*entity.yAxis[1],...anchor];
 return <g data-text-layout="conservative" transform={`matrix(${matrix.join(' ')})`} fill={color} stroke="none" pointerEvents="none">
  <text fontFamily="sans-serif" fontSize={entity.height} xmlSpace="preserve" transform={`scale(${layout.widthFactor} 1)`} style={{whiteSpace:'pre'}}>{layout.lines.map((line,index)=><tspan key={index} x={layout.offsetX/layout.widthFactor} y={layout.offsetY+index*layout.lineHeight}>{line||'\u00a0'}</tspan>)}</text>
 </g>;
}
