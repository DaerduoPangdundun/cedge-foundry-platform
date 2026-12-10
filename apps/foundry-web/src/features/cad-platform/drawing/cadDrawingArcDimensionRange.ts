import {cadDrawingArcBounds,cadDrawingArcPoint,type CadDrawingArcGeometry} from './cadDrawingArc';
import {cadDrawingArcDimensionSource} from './cadDrawingArcDimensionSource';
import {cadDrawingPathEdge} from './cadDrawingPath';
import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';

type Path=Extract<CadDrawingEntity,{kind:'path'}>;
export type CadDrawingArcDimensionRange={
  arcs:CadDrawingArcGeometry[];
  edgeIndices:number[];
  length:number;
  signedRadians:number;
  uniformDirection:boolean;
  anchor:CadDrawingPoint;
  radialDirection:CadDrawingPoint;
  minimumRadius:number;
  span:number;
};

/** An interval visits each authored edge at most once. Closed paths may wrap
 * through edge zero. Open paths retain their authored start/end boundary. */
export function cadDrawingPathDimensionEdgeIndices(path:Path,edgeIndex:number|undefined,edgeCount=1):number[]{
  const total=path.bulges.length;
  if(total<1||total>100000)throw Error('Invalid linked arc edge interval budget');
  if(!Number.isInteger(edgeIndex)||edgeIndex===undefined||edgeIndex<0||edgeIndex>=total
    ||!Number.isInteger(edgeCount)||edgeCount<1||edgeCount>total
    ||!path.closed&&edgeIndex+edgeCount>total)throw Error('Invalid linked arc edge interval');
  return Array.from({length:edgeCount},(_,offset)=>(edgeIndex+offset)%total);
}

class Sum{
  private sum=0;
  private correction=0;
  add(value:number){
    const next=this.sum+value;
    this.correction+=Math.abs(this.sum)>=Math.abs(value)?this.sum-next+value:value-next+this.sum;
    this.sum=next;
  }
  value(){return this.sum+this.correction;}
}

/** Metrics and placement use the stored edges. The interval has no inferred
 * common supporting circle. The leader is radial to its half-length edge. */
export function cadDrawingArcDimensionRange(entity:CadDrawingEntity,edgeIndex?:number,edgeCount?:number):CadDrawingArcDimensionRange{
  let edgeIndices:number[],arcs:CadDrawingArcGeometry[];
  if(entity.kind==='arc'&&edgeCount===undefined){
    edgeIndices=[];
    arcs=[cadDrawingArcDimensionSource(entity,edgeIndex)];
  }else if(entity.kind==='path'){
    edgeIndices=cadDrawingPathDimensionEdgeIndices(entity,edgeIndex,edgeCount);
    arcs=edgeIndices.map(index=>{
      const edge=cadDrawingPathEdge(entity,index);
      if(!edge.arc)throw Error('Arc intervals require every selected edge to be curved');
      return edge.arc;
    });
  }else throw Error('Arc intervals require a standalone arc or an explicit curved path interval');
  const lengthSum=new Sum(),sweepSum=new Sum(),lengths:number[]=[];
  let minimumRadius=Infinity;
  for(const arc of arcs){
    const length=arc.radius*Math.abs(arc.sweepAngle);
    if(!Number.isFinite(length)||length<=0)throw Error('Arc interval lengths must be finite and positive');
    lengths.push(length);
    lengthSum.add(length);
    sweepSum.add(arc.sweepAngle);
    minimumRadius=Math.min(minimumRadius,arc.radius);
  }
  const length=lengthSum.value(),signedRadians=sweepSum.value(),half=length/2;
  if(!Number.isFinite(length)||length<=0||!Number.isFinite(signedRadians))throw Error('Arc interval metrics must be finite');
  const prefix=new Sum();
  let midpointArc=arcs[0]!,ratio=0;
  for(let index=0;index<arcs.length;index++){
    const before=prefix.value();
    prefix.add(lengths[index]!);
    if(half<=prefix.value()){
      midpointArc=arcs[index]!;
      // Arithmetic at an exact join can round the quotient just outside an
      // endpoint. Clamping affects the leader placement only.
      ratio=Math.max(0,Math.min(1,(half-before)/lengths[index]!));
      break;
    }
  }
  const angle=midpointArc.startAngle+midpointArc.sweepAngle*ratio;
  const anchor=cadDrawingArcPoint(midpointArc,ratio),radialDirection:CadDrawingPoint=[Math.cos(angle),Math.sin(angle)];
  const origin=cadDrawingArcPoint(arcs[0]!,0),minimum=[Infinity,Infinity],maximum=[-Infinity,-Infinity];
  for(const arc of arcs){
    const bounds=cadDrawingArcBounds({...arc,center:[arc.center[0]-origin[0],arc.center[1]-origin[1]]});
    for(const axis of [0,1] as const){minimum[axis]=Math.min(minimum[axis]!,bounds.min[axis]);maximum[axis]=Math.max(maximum[axis]!,bounds.max[axis]);}
  }
  const span=Math.max(maximum[0]!-minimum[0]!,maximum[1]!-minimum[1]!);
  if(![...anchor,...radialDirection,span,minimumRadius].every(Number.isFinite)||span<=0)throw Error('Arc interval layout must be finite');
  return{arcs,edgeIndices,length,signedRadians,uniformDirection:arcs.every(arc=>Math.sign(arc.sweepAngle)===Math.sign(arcs[0]!.sweepAngle)),anchor,radialDirection,minimumRadius,span};
}
