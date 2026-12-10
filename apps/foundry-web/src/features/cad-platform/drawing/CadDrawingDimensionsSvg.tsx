import type {CadDrawingDocument,CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingDimensionGeometry} from './cadDrawingGeometry';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {cadDrawingArcSweepDimensionGeometry,cadDrawingArcSweepDimensionText} from './cadDrawingArcSweepDimension';
import {cadDrawingProjectedDimensionLayout} from './cadDrawingProjectedDimension';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {cadDrawingToleranceSuffix} from './cadDrawingDimensionTolerance';

type Props={document:CadDrawingDocument;entityIndex:Pick<ReadonlyMap<string,CadDrawingEntity>,'has'|'get'>;screen:(point:Point)=>Point;zoom:number;locale?:string;spatial?:boolean};
export function CadDrawingDimensionsSvg({document,entityIndex,screen,zoom,locale='en-US',spatial=false}:Props){
 const zh=locale.startsWith('zh');
 return <>{document.dimensions.filter(d=>entityIndex.has(d.entityId)).map(d=>{
    try{if(d.kind==='arc-sweep'){
     const layout=cadDrawingArcSweepDimensionGeometry(entityIndex.get(d.entityId)!,d),a=screen(layout.anchor),label=screen(layout.labelPoint);
     return <g key={d.id} data-dimension-id={d.id} data-dimension-kind="arc-sweep" data-dimension-sweep-radians={layout.signedRadians} data-dimension-sweep-degrees={layout.signedDegrees} stroke="var(--cad-draft-dimension, #667b8c)" strokeWidth={1} fill="none" pointerEvents="none"><path d={`M${a.join(',')} L${label.join(',')}`}/><path d={`M${a[0]-3},${a[1]-3} l6,6`}/><text x={label[0]} y={label[1]-5} textAnchor="middle" stroke="none" fill="var(--cad-draft-dimension-text, #40596b)" fontSize={11} paintOrder="stroke" style={{stroke:'var(--cad-draft-background, #f7f8fa)',strokeWidth:3}}>{zh?'\u6709\u5411\u626b\u89d2':'Arc sweep'}: {cadDrawingArcSweepDimensionText(layout,locale)}</text></g>;
    }if(d.kind==='arc-length'){
     const layout=cadDrawingArcLengthDimensionGeometry(entityIndex.get(d.entityId)!,d),a=screen(layout.anchor),label=screen(layout.labelPoint),unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1,value=layout.value*factor,text=cadDrawingFormatNumber(value);
     return <g key={d.id} data-dimension-id={d.id} data-dimension-kind="arc-length" data-dimension-value={layout.value} stroke="var(--cad-draft-dimension, #667b8c)" strokeWidth={1} fill="none" pointerEvents="none"><path d={`M${a.join(',')} L${label.join(',')}`}/><path d={`M${a[0]-3},${a[1]-3} l6,6`}/><text x={label[0]} y={label[1]-5} textAnchor="middle" stroke="none" fill="var(--cad-draft-dimension-text, #40596b)" fontSize={11} paintOrder="stroke" style={{stroke:'var(--cad-draft-background, #f7f8fa)',strokeWidth:3}}>{zh?'\u5f27\u957f':'Arc length'}: {text} {unit}</text></g>;
    }if(d.kind==='angle'){
     const angular=cadDrawingAngularDimensionGeometry({...document,entities:[entityIndex.get(d.entityId)!]},d),center=screen(angular.center),a=screen(angular.arcStart),b=screen(angular.arcEnd),label=screen(angular.labelPoint),radius=angular.radius*zoom,dx=label[0]-center[0],dy=label[1]-center[1],n=Math.hypot(dx,dy)||1;
     return <g key={d.id} data-dimension-id={d.id} data-dimension-kind="angle" data-angle-degrees={angular.valueDegrees} data-angle-radius-metres={angular.radius} stroke="var(--cad-draft-dimension, #667b8c)" strokeWidth={1} fill="none" pointerEvents="none">
      <path data-angular-dimension-rays d={`M${center.join(',')} L${a.join(',')} M${center.join(',')} L${b.join(',')}`}/>
      <path data-angular-dimension-arc d={spatial?Array.from({length:65},(_,index)=>{const angle=angular.startAngle+angular.sweepAngle*index/64,point=screen([angular.center[0]+Math.cos(angle)*angular.radius,angular.center[1]+Math.sin(angle)*angular.radius]);return `${index?'L':'M'}${point.join(',')}`;}).join(' '):`M${a.join(',')} A${radius},${radius} 0 ${Math.abs(angular.sweepAngle)>Math.PI?1:0} ${angular.sweepAngle>0?0:1} ${b.join(',')}`}/>
      <path d={`M${a[0]-3},${a[1]-3} l6,6 M${b[0]-3},${b[1]-3} l6,6`}/>
      <text x={label[0]+dx/n*10} y={label[1]+dy/n*10} textAnchor="middle" dominantBaseline="middle" stroke="none" fill="var(--cad-draft-dimension-text, #40596b)" fontSize={11} paintOrder="stroke" style={{stroke:'var(--cad-draft-background, #f7f8fa)',strokeWidth:3}}>{Number(angular.valueDegrees.toFixed(4))===360&&angular.valueDegrees<360?'359.9999':cadDrawingFormatNumber(angular.valueDegrees)}{'\u00b0'}</text>
     </g>;
    }const geometry=cadDrawingDimensionGeometry({...document,entities:[entityIndex.get(d.entityId)!]},d),{start,end,offset}=geometry;
     const length=Math.hypot(end[0]-start[0],end[1]-start[1]),nx=length?-(end[1]-start[1])/length:0,ny=length?(end[0]-start[0])/length:1;
     const projected=d.kind==='aligned'&&d.axis?cadDrawingProjectedDimensionLayout(start,end,offset,d.axis):null;
     const radial=geometry.kind!=='aligned',radialLayout=radial?cadDrawingRadialDimensionLayout(start,end,offset,d.textOffset):null,a:Point=projected?projected.a:radialLayout?radialLayout.start:[start[0]+nx*offset,start[1]+ny*offset],b:Point=projected?projected.b:radialLayout?radialLayout.end:[end[0]+nx*offset,end[1]+ny*offset],sa=screen(a),sb=screen(b);
     const labelPoint=projected?screen(projected.textPoint):radialLayout?screen(radialLayout.textPoint):[(sa[0]+sb[0])/2,(sa[1]+sb[1])/2];
     const unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
     const format=(metres:number)=>cadDrawingFormatNumber(metres*factor);
     const label=`${geometry.kind==='diameter'?'Ø ':geometry.kind==='radius'?'R ':''}${format(geometry.value)}${cadDrawingToleranceSuffix(d.tolerance,format)} ${unit}`;
     return <g key={d.id} data-dimension-id={d.id} data-dimension-kind={radial?geometry.kind:undefined} data-dimension-axis={d.axis} data-dimension-value={geometry.value} stroke="var(--cad-draft-dimension, #667b8c)" strokeWidth={1} fill="none" pointerEvents="none">
      <path d={`M${screen(start).join(',')} L${sa.join(',')} L${sb.join(',')} L${screen(end).join(',')}`}/>
      <path d={`M${sa[0]-3},${sa[1]-3} l6,6 M${sb[0]-3},${sb[1]-3} l6,6`}/>
      <text x={labelPoint[0]} y={projected||radial&&d.textOffset!==undefined?labelPoint[1]:labelPoint[1]-5} transform={!spatial&&projected?`rotate(${-projected.angle} ${labelPoint[0]} ${labelPoint[1]})`:undefined} dominantBaseline={projected||radial&&d.textOffset!==undefined?"middle":undefined} textAnchor="middle" stroke="none" fill="var(--cad-draft-dimension-text, #40596b)" fontSize={11} paintOrder="stroke" style={{stroke:'var(--cad-draft-background, #f7f8fa)',strokeWidth:3}}>{label}</text>
     </g>;
    }catch{return null;}
   })}</>;
}
