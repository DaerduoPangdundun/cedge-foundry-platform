import type {SVGProps} from 'react';
import {cadDrawingEllipseCenter,cadDrawingEllipsePoint,type CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';

const svgOperand=(value:number)=>Number.isFinite(value)&&Number.isFinite(Math.fround(value))&&(value===0||Math.fround(value)!==0);

function directScreenError(matrix:number[],radius:number){
 const localError=Math.abs(radius-Math.fround(radius))+radius*2**-23;
 let error=0;
 for(const [a,b,translation] of [[matrix[0]!,matrix[2]!,matrix[4]!],[matrix[1]!,matrix[3]!,matrix[5]!]]){
  const coefficientError=radius*(Math.abs(a-Math.fround(a))+Math.abs(b-Math.fround(b)));
  const operandError=localError*(Math.abs(a)+Math.abs(b))+Math.abs(translation-Math.fround(translation));
  const arithmeticError=8*2**-23*(radius*(Math.abs(a)+Math.abs(b))+Math.abs(translation));
  error=Math.max(error,coefficientError+operandError+arithmeticError);
 }
 return error;
}

export function CadDrawingEllipseIcon(){return <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true"><ellipse cx={8} cy={8} rx={6} ry={3.5} fill="none" stroke="currentColor" strokeWidth={1.5}/></svg>;}

function drawing(ellipse:CadDrawingEllipseGeometry,screen:(point:Point)=>Point,zoom:number){
 const center=screen(cadDrawingEllipseCenter(ellipse)),{frame,radius,startAngle,sweepAngle}=ellipse;
 const matrix=[zoom*frame.xAxis[0],-zoom*frame.xAxis[1],zoom*frame.yAxis[0],-zoom*frame.yAxis[1],...center];
 const local=(ratio:number):Point=>{const angle=startAngle+sweepAngle*ratio;return[radius*Math.cos(angle),radius*Math.sin(angle)];};
 const start=local(0),end=local(1),closed=Math.abs(sweepAngle)===2*Math.PI;
 if(matrix.every(svgOperand)&&[radius,...start,...end].every(svgOperand)&&radius>0&&directScreenError(matrix,radius)<.2){
  const command=(ratio:number,large:boolean)=>`A${radius},${radius} 0 ${large?1:0} ${sweepAngle>0?1:0} ${local(ratio).join(',')}`;
  const path=`M${start.join(',')} ${closed?`${command(.5,false)} ${command(1,false)} Z`:command(1,Math.abs(sweepAngle)>Math.PI)}`;
  return{path,transform:`matrix(${matrix.join(' ')})`,method:'local-affine-svg'};
 }
 // This subdivision is display-only. The stored support, selection and
 // quantities continue to use the analytic geometry and shared evaluator.
 const curvature=zoom*Math.hypot(radius*frame.xAxis[0],radius*frame.xAxis[1],radius*frame.yAxis[0],radius*frame.yAxis[1]);
 if(!Number.isFinite(curvature))throw Error('Ellipse cannot be displayed at this zoom');
 let evaluations=0;
 const at=(ratio:number)=>{
  if(++evaluations>8192)throw Error('Ellipse display work budget exceeded');
  const point=screen(cadDrawingEllipsePoint(ellipse,ratio));
  if(!point.every(Number.isFinite))throw Error('Ellipse display exceeds numeric range');
  return point;
 };
 const points:Point[]=[at(0)];
 const split=(from:number,to:number,depth:number)=>{
  const angle=Math.abs(sweepAngle)*(to-from),deviation=curvature*(angle/8)*angle;
  if(deviation>.35){
   if(depth>=30)throw Error('Ellipse display tolerance could not be reached');
   const middle=(from+to)/2;split(from,middle,depth+1);split(middle,to,depth+1);
  }else points.push(at(to));
 };
 split(0,1,0);
 return{path:points.map((point,index)=>`${index?'L':'M'}${point.join(',')}`).join(' ')+(closed?' Z':''),transform:undefined,method:'bounded-world-display'};
}

export function CadDrawingEllipseSvg({entity,screen,zoom,color='#344454',strokeWidth=1.5,preview=false,locale='zh-CN',...attributes}:{entity:CadDrawingEllipseGeometry;screen:(point:Point)=>Point;zoom:number;color?:string;strokeWidth?:number;preview?:boolean;locale?:string}&Omit<SVGProps<SVGGElement>,'color'>){
 try{
  const result=drawing(entity,screen,zoom);
  return <g {...attributes} data-entity-kind="ellipse" data-ellipse-display-method={result.method} pointerEvents="none"><path d={result.path} transform={result.transform} vectorEffect="non-scaling-stroke" fill="none" stroke={color} strokeWidth={strokeWidth} strokeDasharray={preview?'6 3':undefined}/></g>;
 }catch(error){
  return <g {...attributes} data-ellipse-display-error="true"><title>{error instanceof Error?error.message:String(error)}</title><text x={12} y={58} fill="#a66321" fontSize={12}>{locale.startsWith('zh')?'椭圆显示未完成':'Ellipse display incomplete'}</text></g>;
 }
}
