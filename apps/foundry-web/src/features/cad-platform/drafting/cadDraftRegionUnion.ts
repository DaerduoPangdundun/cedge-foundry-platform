import {Vector3} from 'three';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadTransformMatrix} from '../modeling/cadObjectTransform';
import {cadSketchClosure,cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftEditableProfile} from './cadDraftEditableProfile';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftRegionUnionArea} from './cadDraftRegionUnionArea';
export type CadDraftRegionUnion={sourceIds:string[];grossAreaM2:number;areaM2:number;overlapAreaM2:number;regions:{points:CadSketchPoint[];holes:CadSketchPoint[][];component?:CadProfile}[]};
/** Union footprints only when all source prisms occupy the same vertical interval.
 * Output stays in the active (first) source's local frame. Holes remain preview-only. */
export function cadDraftRegionUnion(components:readonly CadModelComponent[]):CadDraftRegionUnion{
 if(components.length<2||components.length>100||new Set(components.map(c=>c.id)).size!==components.length)throw Error('Select at least two distinct floor regions.');
 const profiles=components.map(c=>c.kind==='profile_extrusion'?c:cadDraftEditableProfile(c));
 const paths=profiles.map(p=>p&&cadDraftPath(p)),quantities=profiles.map(p=>p&&cadDraftQuantities(p));
 if(profiles.some(p=>!p||cadDraftValidate(p)||!Number.isFinite(p.base)||Math.abs(p.base)>100000||!Number.isFinite(p.height)||p.height<.001||p.height>100000)||paths.some(p=>!p||cadSketchValidation(p.outline))||quantities.some(q=>!q?.ok))throw Error('Select valid horizontal slabs or closed profiles.');
 let interval:readonly[number,number]|undefined;
 for(const profile of profiles){const p=profile!,matrix=cadTransformMatrix(p.transform),a=new Vector3(0,0,p.base).applyMatrix4(matrix),b=new Vector3(0,0,p.base+p.height).applyMatrix4(matrix),lo=Math.min(a.z,b.z),hi=Math.max(a.z,b.z),tolerance=Math.max(1e-9,Number.EPSILON*64*Math.max(1,Math.abs(lo),Math.abs(hi)));
  if(!Number.isFinite(lo)||!Number.isFinite(hi)||!(hi>lo)||Math.hypot(a.x-b.x,a.y-b.y)>1e-8||interval&&(Math.abs(lo-interval[0])>tolerance||Math.abs(hi-interval[1])>tolerance))throw Error('Floor elevations and thicknesses must match.');interval=[lo,hi];}
 const outlines=paths.map(path=>path!.outline),expected=cadDraftRegionUnionArea(outlines);if(expected===undefined)throw Error('Union area exceeded its verification budget.');
 const reader=new GeoJSONReader(),writer=new GeoJSONWriter(),origin=outlines[0]![0]!,active=profiles[0]!;
 const polygon=(points:readonly CadSketchPoint[])=>reader.read({type:'Polygon',coordinates:[[...points,points[0]!].map(p=>[p[0]-origin[0],p[1]-origin[1]])]});
 let geometry=polygon(outlines[0]!);for(const outline of outlines.slice(1))geometry=OverlayOp.union(geometry,polygon(outline));
 const raw=writer.write(geometry) as {type?:unknown;coordinates?:unknown},polygons=raw.type==='Polygon'?[raw.coordinates]:raw.type==='MultiPolygon'?raw.coordinates:undefined;
 if(!Array.isArray(polygons)||!polygons.length)throw Error('Unsupported union topology.');
 const sourcePoints=outlines.flat(),tolerance=Math.max(1e-12,Number.EPSILON*32*Math.max(1,...sourcePoints.flat().map(Math.abs)));
 const ring=(value:unknown):CadSketchPoint[]=>{if(!Array.isArray(value))throw Error('Invalid union ring.');const points:CadSketchPoint[]=[];for(const p of value){if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))throw Error('Invalid union coordinate.');const world:CadSketchPoint=[p[0]+origin[0],p[1]+origin[1]],source=sourcePoints.find(v=>Math.hypot(v[0]-world[0],v[1]-world[1])<=tolerance),next:CadSketchPoint=source?[...source]:world,last=points.at(-1);if(!last||Math.hypot(next[0]-last[0],next[1]-last[1])>tolerance)points.push(next);}if(points.length>1&&Math.hypot(points[0]![0]-points.at(-1)![0],points[0]![1]-points.at(-1)![1])<=tolerance)points.pop();let changed=true;while(changed&&points.length>3){changed=false;for(let i=0;i<points.length;i++){const a=points[(i+points.length-1)%points.length]!,b=points[i]!,c=points[(i+1)%points.length]!,length=Math.hypot(c[0]-a[0],c[1]-a[1]),cross=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),forward=(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]);if(length>tolerance&&Math.abs(cross)<=tolerance*length&&forward>=0){points.splice(i,1);changed=true;break;}}}if(cadSketchValidation(points))throw Error('Union contour exceeds supported limits.');return points;};
 let areaM2=0;
 const regions=polygons.map(value=>{if(!Array.isArray(value)||!value.length)throw Error('Invalid union polygon.');const points=ring(value[0]),holes=value.slice(1).map(ring),area=cadSketchClosure(points).areaM2!-holes.reduce((sum,hole)=>sum+cadSketchClosure(hole).areaM2!,0);if(!(area>0))throw Error('Invalid union area.');areaM2+=area;
  const local=points.map(p=>cadDraftLocalPoint(active,p)!);if(cadSketchValidation(local))throw Error('Invalid union in the active frame.');const component:CadProfile={...structuredClone(active),points:local};return {points,holes,...(!holes.length?{component}:{})};});
 const grossAreaM2=quantities.reduce((sum,q)=>sum+(q?.ok?q.areaM2:0),0);
 if(!Number.isFinite(areaM2)||Math.abs(areaM2-expected)>Math.max(1e-12,expected*1e-8)||areaM2>grossAreaM2+Math.max(1e-12,grossAreaM2*1e-8))throw Error('Union area did not pass the independent check.');
 return {sourceIds:components.map(c=>c.id),grossAreaM2,areaM2,overlapAreaM2:Math.max(0,grossAreaM2-areaM2),regions};
}
