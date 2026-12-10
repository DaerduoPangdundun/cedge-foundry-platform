import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadDrawingLimits,cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingShape} from './cadDrawingGeometry';
export type CadDrawingRegularPolygonMode='inscribed'|'circumscribed';
const fail=(message:string):never=>{throw Error('Cannot create regular polygon: '+message);};
/** Rotate a local radius vector using an anchored point. Exactly cardinal
 * vertex indices get exact sine/cosine; no angular epsilon snaps other rays. */
function rotated(anchor:Point,vector:Point,index:number,sides:number):Point{
 const quarter=4*index;let sine:number,minusOne:number;
 if(quarter%sides===0){const q=(quarter/sides)%4;sine=q===1?1:q===3?-1:0;minusOne=q===0?0:q===2?-2:-1;}
 else{const angle=2*Math.PI*(index/sides);sine=Math.sin(angle);minusOne=-2*Math.sin(angle/2)**2;}
 return[anchor[0]+minusOne*vector[0]-sine*vector[1],anchor[1]+sine*vector[0]+minusOne*vector[1]];
}
/** A real closed CCW polyline. Inscribed reference is vertex zero;
 * circumscribed reference is the midpoint of edge zero, at the apothem.
 * Units/IDs/source ownership are supplied by the caller, never invented here. */
export function cadDrawingRegularPolygonShape(center:Point,reference:Point,sides:number,mode:CadDrawingRegularPolygonMode='inscribed'):CadDrawingShape{
 if(!Number.isInteger(sides)||sides<3||sides>10000||sides>cadDrawingLimits.vertices)fail('side count must be an integer from 3 to 10000 within the drawing vertex budget');
 if(mode!=='inscribed'&&mode!=='circumscribed')fail('construction mode is invalid');const c=cadDrawingValidatePoint(center),ref=cadDrawingValidatePoint(reference),dx=ref[0]-c[0],dy=ref[1]-c[1],radiusOrApothem=Math.hypot(dx,dy);
 if(!Number.isFinite(radiusOrApothem)||radiusOrApothem===0)fail('centre and reference must be distinct');
 const half=Math.PI/sides,tangent=sides===4?1:Math.tan(half),expectedSide=mode==='inscribed'?2*radiusOrApothem*Math.sin(half):2*radiusOrApothem*tangent;
 if(!Number.isFinite(expectedSide)||expectedSide<=1e-9)fail('polygon edges must exceed 1e-9 metres and remain distinguishable');
 let first:Point=[...ref],vector:Point=[dx,dy];
 if(mode==='circumscribed'){first=[ref[0]+tangent*dy,ref[1]-tangent*dx];vector=[dx+tangent*dy,dy-tangent*dx];}
 const points:Point[]=[];
 for(let i=0;i<sides;i++)points.push(i===0?[...first]:mode==='circumscribed'&&i===1?[ref[0]-tangent*dy,ref[1]+tangent*dx]:rotated(first,vector,i,sides));
 // Complete admission checks every actual vertex and the closing edge. Circle
 // radius limits do not apply: a valid tiny triangle can have radius <1e-9 m.
 const checked=cadValidateDrawingEntity({id:'regular-polygon-validation',layerId:'0',kind:'polyline',points,closed:true});if(checked.kind!=='polyline')return fail('closed polyline admission failed');
 const predicates=createCadPlanarPredicates();for(let i=0;i<sides;i++)if(predicates.orientation(checked.points[(i+sides-1)%sides]!,checked.points[i]!,checked.points[(i+1)%sides]!)<=0)fail('a polygon corner is degenerate or cannot retain CCW convexity at this coordinate precision');
 return{kind:'polyline',points:checked.points,closed:true};
}
