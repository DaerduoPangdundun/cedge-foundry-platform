import type {CadDrawingPoint as Point} from './cadDrawingDocument';
export type CadDrawingProjectedDimensionGeometry={a:Point;b:Point;textPoint:Point;height:number;angle:number;value:number};
const finite=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&[0,1].every(i=>Object.hasOwn(p,i)&&typeof p[i]==='number'&&Number.isFinite(p[i]));
/** Horizontal/vertical auxiliary layout, in metres; angle is in degrees as in
 * the existing aligned layout. Source admission is handled by the document.
 * Zero projected length remains a valid linked dimension after rotation. */
export function cadDrawingProjectedDimensionLayout(start:Point,end:Point,offset:number,axis:'x'|'y'):CadDrawingProjectedDimensionGeometry{
 if(!finite(start)||!finite(end)||!Number.isFinite(offset)||offset===0||axis!=='x'&&axis!=='y')throw Error('Invalid projected dimension');
 const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
 if(!Number.isFinite(length)||length===0)throw Error('Projected dimension requires distinct finite endpoints');
 const height=Math.min(.25,Math.abs(offset)/4,length/5);if(!Number.isFinite(height)||height<=0)throw Error('Projected dimension layout is not numerically representable');
 const projected=axis==='x'?0:1,fixed=projected===0?1:0;
 const coordinate=(offset>0?Math.max(start[fixed],end[fixed]):Math.min(start[fixed],end[fixed]))+offset;
 const a:Point=[...start],b:Point=[...end];a[fixed]=coordinate;b[fixed]=coordinate;
 const textPoint:Point=[a[0]/2+b[0]/2,a[1]/2+b[1]/2];textPoint[fixed]+=Math.sign(offset)*height;
 const value=Math.abs(projected===0?dx:dy);if(!finite(a)||!finite(b)||!finite(textPoint)||!Number.isFinite(value))throw Error('Projected dimension layout must remain finite');
 return {a,b,textPoint,height,angle:axis==='x'?0:90,value};
}
