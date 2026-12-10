import {cadSketchParsePoint,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftExpressionLength} from './cadDraftExpression';
import type {CadDraftTool} from './cadDraftTypes';

/** Explicit coordinates remain authoritative. A scalar follows the snapped
 * pointer, or the signed positive world axis when a wall-drawing axis is locked.
 * A circle radius can use +X when no pointer direction has been established. */
export function cadDraftPointInput(text:string,tool:CadDraftTool,origin?:CadSketchPoint,pointer?:CadSketchPoint|null,axis?:'x'|'y'|null):CadSketchPoint|null{
 const coordinate=cadSketchParsePoint(text,origin);
 if(coordinate)return coordinate;
 if(!['line','polyline','circle'].includes(tool)||!origin||!origin.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))return null;
 const length=cadDraftExpressionLength(text,Infinity);
 if(length===null||length===0)return null;
 const bounded=(point:CadSketchPoint)=>point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)?point:null;
 if(axis&&tool!=='circle')return bounded(axis==='x'?[origin[0]+length,origin[1]]:[origin[0],origin[1]+length]);
 if(length<0)return null;
 if(!pointer)return tool==='circle'?bounded([origin[0]+length,origin[1]]):null;
 if(!pointer.every(Number.isFinite))return null;
 const dx=pointer[0]-origin[0],dy=pointer[1]-origin[1],distance=Math.hypot(dx,dy);
 if(!Number.isFinite(distance))return null;
 if(distance<=1e-9)return tool==='circle'?bounded([origin[0]+length,origin[1]]):null;
 const point:CadSketchPoint=[origin[0]+dx/distance*length,origin[1]+dy/distance*length];
 return bounded(point);
}
