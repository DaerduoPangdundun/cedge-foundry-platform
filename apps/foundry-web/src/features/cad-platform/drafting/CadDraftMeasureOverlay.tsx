import {cadDraftMeasure,type CadDraftRuler} from './cadDraftMeasure';
import type {CadSketchPoint as Point} from '../modeling/cadSketchGeometry';

export type CadDraftMeasureOverlayProps={rulers:readonly CadDraftRuler[];selectedId:number|null;screen:(point:Point)=>Point;locale?:string};
/** Presentation only: world measurement remains independent of pan/zoom. All
 * strokes, caps and handles use screen coordinates and never receive pointers. */
export function CadDraftMeasureOverlay({rulers,selectedId,screen,locale='en-US'}:CadDraftMeasureOverlayProps){
 let numbers:Intl.NumberFormat;try{numbers=new Intl.NumberFormat(locale,{maximumSignificantDigits:6,useGrouping:false});}catch{numbers=new Intl.NumberFormat('en-US',{maximumSignificantDigits:6,useGrouping:false});}
 const number=(value:number)=>value!==0&&Math.abs(value)<.000001?new Intl.NumberFormat(numbers.resolvedOptions().locale,{maximumSignificantDigits:6,notation:'scientific',useGrouping:false}).format(value):numbers.format(value);
 const distance=(metres:number)=>metres===0?'0 m':metres>=1?`${number(metres)} m`:metres>=.01?`${number(metres*100)} cm`:`${number(metres*1000)} mm`;
 return <g data-testid="cad-draft-measurements" pointerEvents="none" aria-hidden="true" fill="none">
  {rulers.map(ruler=>{
   const value=cadDraftMeasure(ruler.points);if(!Number.isFinite(ruler.id)||!value||value.segmentsM.length!==ruler.points.length-1||!Number.isFinite(value.totalLengthM)||value.totalLengthM<0||value.segmentsM.some(length=>!Number.isFinite(length)||length<0)||value.angleDegrees!==null&&!Number.isFinite(value.angleDegrees))return null;
   const points=ruler.points.map(point=>screen([point[0],point[1]]));if(points.some(point=>!point||point.length!==2||!Number.isFinite(point[0])||!Number.isFinite(point[1]))||points.slice(1).some((point,index)=>!Number.isFinite(Math.hypot(point[0]-points[index]![0],point[1]-points[index]![1]))))return null;
   const active=ruler.id===selectedId,color=active?'#b65d13':'#427586';
   const textStyle={paintOrder:'stroke' as const,fontWeight:active?600:500};
   let arc:string|undefined,angleLabel:Point=points.length===3?[points[1]![0]+12,points[1]![1]-16]:[0,0];
   if(points.length===3&&value.angleDegrees!==null){
    const center=points[1]!,a:Point=[points[0]![0]-center[0],points[0]![1]-center[1]],b:Point=[points[2]![0]-center[0],points[2]![1]-center[1]],la=Math.hypot(...a),lb=Math.hypot(...b);
    if(la>0&&lb>0){
     const u:Point=[a[0]/la,a[1]/la],v:Point=[b[0]/lb,b[1]/lb],cross=u[0]*v[1]-u[1]*v[0],angle=Math.atan2(Math.abs(cross),u[0]*v[0]+u[1]*v[1]),radius=Math.min(22,la/2,lb/2);
     if(radius>=.5&&angle>1e-6&&Math.PI-angle>1e-6){
      arc=`M ${center[0]+u[0]*radius} ${center[1]+u[1]*radius} A ${radius} ${radius} 0 0 ${cross>0?1:0} ${center[0]+v[0]*radius} ${center[1]+v[1]*radius}`;
      const length=Math.hypot(u[0]+v[0],u[1]+v[1]);
      if(length>0)angleLabel=[center[0]+(u[0]+v[0])/length*(radius+15),center[1]+(u[1]+v[1])/length*(radius+15)];
     }
    }
   }
   return <g key={ruler.id} data-measure-id={ruler.id} data-measure-distance-m={value.totalLengthM} data-measure-angle-deg={value.angleDegrees??undefined} data-measure-active={active?'true':'false'} stroke={color} strokeWidth={active?2:1.25} strokeLinecap="round" strokeLinejoin="round">
    {points.slice(1).map((b,index)=>{
     const a=points[index]!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),nx=length?-dy/length:0,ny=length?dx/length:-1,mid:Point=[a[0]/2+b[0]/2,a[1]/2+b[1]/2];
     const normalSign=ny>0?-1:1,label:Point=[mid[0]+nx*14*normalSign,mid[1]+ny*14*normalSign];
     return <g key={index} data-measure-segment={index}>
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} vectorEffect="non-scaling-stroke"/>
      {[a,b].map((p,end)=><line key={end} data-measure-cap={end} x1={p[0]-nx*4} y1={p[1]-ny*4} x2={p[0]+nx*4} y2={p[1]+ny*4} vectorEffect="non-scaling-stroke"/>)}
      <text data-measure-label="distance" x={label[0]} y={label[1]} textAnchor="middle" dominantBaseline="central" fill={color} stroke="#fff" strokeWidth={3} fontSize={12} style={textStyle}>{distance(value.segmentsM[index]!)}</text>
     </g>;
    })}
    {points.map((p,index)=><circle key={index} data-measure-handle="point" data-measure-point={index} cx={p[0]} cy={p[1]} r={4} fill="none" vectorEffect="non-scaling-stroke"/>)}
    {points.length===2?<circle data-measure-handle="midpoint" cx={points[0]![0]/2+points[1]![0]/2} cy={points[0]![1]/2+points[1]![1]/2} r={4} fill="none" vectorEffect="non-scaling-stroke"/>:null}
    {arc?<path data-measure-arc="inner" d={arc} fill="none" vectorEffect="non-scaling-stroke"/>:null}
    {value.angleDegrees!==null?<text data-measure-label="angle" x={angleLabel[0]} y={angleLabel[1]} textAnchor={arc?'middle':undefined} dominantBaseline={arc?'central':undefined} fill={color} stroke="#fff" strokeWidth={3} fontSize={13} style={textStyle}>{number(value.angleDegrees)}°</text>:null}
   </g>;
  })}
 </g>;
}
