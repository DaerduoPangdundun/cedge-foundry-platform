import type {CadSketchPoint} from './cadSketchGeometry';
import {cadParseLengthMetres} from './cadLengthInput';

const NUMBER='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const ANGLE=new RegExp(`^(${NUMBER})\\s*(deg|°|rad)?$`,'u');
const cardinal=(quarters:number):CadSketchPoint=>{
 switch((quarters%4+4)%4){case 0:return [1,0];case 1:return [0,1];case 2:return [-1,0];default:return [0,-1];}
};
function direction(value:number,radians:boolean):CadSketchPoint{
 if(!radians){
  // Keep the signed remainder. Adding360 before modulo would erase legitimate
  // tiny positive/negative angles through floating-point cancellation.
  const degrees=value%360,quarters=degrees/90;
  if(Number.isInteger(quarters))return cardinal(quarters);
  const angle=degrees*Math.PI/180;return [Math.cos(angle),Math.sin(angle)];
 }
 const quarter=Math.PI/2,quarters=Math.round(value/quarter);
 // Exact reconstruction also recognizes multi-turn cardinal literals such as
 // String(1000*Math.PI), whose remainder alone may contain rounding residue.
 // No epsilon snapping: a distinct representable near-cardinal angle survives.
 if(Number.isSafeInteger(quarters)&&value===quarters*quarter)return cardinal(quarters);
 const angle=value%(2*Math.PI),reducedQuarters=angle/quarter;
 if(Number.isInteger(reducedQuarters))return cardinal(reducedQuarters);
 return [Math.cos(angle),Math.sin(angle)];
}

/** Relative world-XY polar point: positive length, CCW angle from +X.
 * Bare length is metres, bare angle is degrees; this is not an evaluator. */
export function cadParsePolarPoint(text:string,origin?:CadSketchPoint):CadSketchPoint|null{
 if(typeof text!=='string'||!Array.isArray(origin)||origin.length!==2||!Number.isFinite(origin[0])||!Number.isFinite(origin[1])||Math.abs(origin[0])>100000||Math.abs(origin[1])>100000)return null;
 const input=text.trim();if(!input.startsWith('@')||input.includes(','))return null;
 const parts=input.slice(1).split('<');if(parts.length!==2)return null;
 const length=cadParseLengthMetres(parts[0]!,Infinity),angle=ANGLE.exec(parts[1]!.trim());
 if(length===null||length<=0||!angle)return null;
 const value=Number(angle[1]);if(!Number.isFinite(value))return null;
 const [x,y]=direction(value,angle[2]==='rad'),point:CadSketchPoint=[origin[0]+length*x,origin[1]+length*y];
 if(point.some(coordinate=>!Number.isFinite(coordinate)||Math.abs(coordinate)>100000))return null;
 return point.map(coordinate=>Object.is(coordinate,-0)?0:coordinate) as CadSketchPoint;
}
