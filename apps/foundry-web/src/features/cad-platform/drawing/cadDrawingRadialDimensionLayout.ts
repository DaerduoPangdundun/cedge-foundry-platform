import type{CadDrawingPoint as Point}from'./cadDrawingDocument';
export type CadDrawingRadialDimensionLayout={start:Point;end:Point;textPoint:Point;normalGap:number;textHeight:number;leaderLength:number};
/** Shared legacy radial presentation only. This is not a new annotation mode,
 * geometry/quantity admission or native association. An explicit text offset
 * overrides only the signed normal gap; legacy style/leader values stay fixed. */
export function cadDrawingRadialDimensionLayout(start:Point,end:Point,offset:number,textOffset?:number):CadDrawingRadialDimensionLayout{
 const finite=(point:Point)=>Array.isArray(point)&&point.length===2&&Object.hasOwn(point,0)&&Object.hasOwn(point,1)&&point.every(value=>typeof value==='number'&&Number.isFinite(value));
 if(!finite(start)||!finite(end)||!Number.isFinite(offset)||offset===0)throw Error('Invalid legacy radial dimension layout');
 if(textOffset!==undefined&&(typeof textOffset!=='number'||!Number.isFinite(textOffset)||Math.abs(textOffset)>100000))throw Error('Invalid radial text offset');
 const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
 if(!Number.isFinite(length)||length<=0)throw Error('Radial dimension requires a finite nonzero baseline');
 const normalGap=textOffset!==undefined?textOffset:Math.sign(offset)*Math.min(Math.abs(offset)/8,length/10),textPoint:Point=[start[0]+dx/2-dy/length*normalGap,start[1]+dy/2+dx/length*normalGap],textHeight=Math.min(Math.abs(offset)/4,length/8,.25);
 if(!textPoint.every(Number.isFinite)||!Number.isFinite(textHeight))throw Error('Radial text layout cannot be represented');
 if(textOffset!==undefined&&textOffset!==0&&textPoint[0]===start[0]+dx/2&&textPoint[1]===start[1]+dy/2)throw Error('Radial text offset cannot be represented at this precision');
 // Preserve the existing formula even for subnormal nonzero offsets. Its possible
 // font-height underflow is an explicitly retained legacy style limitation.
 return{start:[...start],end:[...end],textPoint,normalGap,textHeight,leaderLength:Math.abs(offset)};
}
