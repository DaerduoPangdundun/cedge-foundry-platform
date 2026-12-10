import type {CadDrawingPoint} from './cadDrawingDocument';

/** Drawing-space grid uses 1/2/5 steps with at least 32 screen pixels per cell. */
export function cadDrawingGridScale(zoom:number){
 if(!Number.isFinite(zoom)||zoom<=0)throw Error('Invalid drawing grid zoom');
 const target=32/zoom,magnitude=10**Math.floor(Math.log10(target)),fraction=target/magnitude;
 const multiple=fraction<=1?1:fraction<=2?2:fraction<=5?5:10;
 const step=magnitude*multiple,spacing=step*zoom;
 if(!Number.isFinite(spacing)||spacing<=0)throw Error('Drawing grid cannot be represented at this zoom');
 return {step,spacing,majorSpacing:spacing*5};
}

/** Absolute grid coordinates retain the fixed coordinate of an axis constraint. */
export function cadDrawingSnapToGrid(point:CadDrawingPoint,step:number,axis?:'x'|'y'|null,origin?:CadDrawingPoint):CadDrawingPoint|null{
 if(!Number.isFinite(step)||step<=0||!point.every(Number.isFinite))return null;
 const coordinate=(value:number)=>{
  const snapped=Math.round(value/step)*step;
  return Object.is(snapped,-0)?0:snapped;
 };
 const result:CadDrawingPoint=[axis==='y'&&origin?origin[0]:coordinate(point[0]),axis==='x'&&origin?origin[1]:coordinate(point[1])];
 return result.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)?result:null;
}
