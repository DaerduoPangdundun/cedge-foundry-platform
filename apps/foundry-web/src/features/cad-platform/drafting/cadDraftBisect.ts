import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftEditableProfile} from './cadDraftEditableProfile';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
export type CadDraftCutLine=readonly [CadSketchPoint,CadSketchPoint];
export type CadDraftBisect={sourceId:string;sourceSignature:string;line:CadDraftCutLine;areaM2:number;regions:{points:CadSketchPoint[];component:CadProfile;areaM2:number}[]};

/** Split by the infinite WCS line. A concave input may produce more than two
 * connected regions; none is silently discarded or connected by a fake bridge. */
export function cadDraftBisect(source:CadModelComponent,line:CadDraftCutLine):CadDraftBisect{
 const profile=source.kind==='profile_extrusion'?source:cadDraftEditableProfile(source);
 const path=profile&&cadDraftPath(profile),quantity=profile&&cadDraftQuantities(profile);
 if(!profile||!path||!quantity?.ok||cadDraftValidate(profile)||cadSketchValidation(path.outline)||!Number.isFinite(profile.height)||profile.height<.001||profile.height>100000||!Number.isFinite(profile.base)||Math.abs(profile.base)>100000)throw Error('Select one valid horizontal slab or closed profile.');
 if(line.length!==2||line.some(p=>p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)))throw Error('Invalid cut coordinates.');
 const [a,b]=line,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
 if(length<.001)throw Error('The cut line needs two distinct points at least 1 mm apart.');
 const tx=dx/length,ty=dy/length;
 const local=path.outline.map(([x,y])=>[(x-a[0])*tx+(y-a[1])*ty,-(x-a[0])*ty+(y-a[1])*tx] as CadSketchPoint);
 const xs=local.map(p=>p[0]),ys=local.map(p=>p[1]),minY=Math.min(...ys),maxY=Math.max(...ys);
 if(minY>=-1e-8||maxY<=1e-8)throw Error('The infinite cut line must cross the region interior.');
 const minX=Math.min(...xs)-1,maxX=Math.max(...xs)+1,reader=new GeoJSONReader(),writer=new GeoJSONWriter();
 const polygon=(points:readonly CadSketchPoint[])=>reader.read({type:'Polygon',coordinates:[[...points,points[0]!]]});
 const geometry=polygon(local),rings:unknown[]=[];
 function collect(value:unknown,depth=0){
  if(depth>8||!value||typeof value!=='object')throw Error('Unsupported cut topology.');
  const raw=value as {type?:unknown;coordinates?:unknown;geometries?:unknown};
  if(raw.type==='GeometryCollection'){
   if(!Array.isArray(raw.geometries))throw Error('Invalid cut collection.');
   raw.geometries.forEach(item=>collect(item,depth+1));return;
  }
  // Keep every polygon; boundary-only line/point contacts have zero area.
  if(['Point','MultiPoint','LineString','MultiLineString'].includes(String(raw.type)))return;
  const polygons=raw.type==='Polygon'?[raw.coordinates]:raw.type==='MultiPolygon'?raw.coordinates:undefined;
  if(!Array.isArray(polygons)||!polygons.length)throw Error('The cut did not produce valid regions.');
  for(const item of polygons){if(!Array.isArray(item)||item.length!==1)throw Error('Unsupported cut topology.');rings.push(item[0]);}
 }
 for(const [lo,hi] of [[0,maxY+1],[minY-1,0]]){
  const before=rings.length;collect(writer.write(OverlayOp.intersection(geometry,polygon([[minX,lo],[maxX,lo],[maxX,hi],[minX,hi]]))));
  if(rings.length===before)throw Error('The cut did not produce positive-area regions on both sides.');
 }
 const tolerance=Math.max(1e-12,Number.EPSILON*32*Math.max(1,...path.outline.flat().map(Math.abs)));
 const regions=rings.map(ring=>{
  if(!Array.isArray(ring))throw Error('Invalid cut ring.');
  const points:CadSketchPoint[]=[];
  for(const p of ring){
   if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))throw Error('Invalid cut coordinate.');
   const world:CadSketchPoint=[a[0]+p[0]*tx-p[1]*ty,a[1]+p[0]*ty+p[1]*tx];
   const original=path.outline.find(point=>Math.hypot(point[0]-world[0],point[1]-world[1])<=tolerance),point:CadSketchPoint=original?[...original]:world,last=points.at(-1);
   if(!last||Math.hypot(last[0]-point[0],last[1]-point[1])>tolerance)points.push(point);
  }
  if(points.length>1&&Math.hypot(points[0]![0]-points.at(-1)![0],points[0]![1]-points.at(-1)![1])<=tolerance)points.pop();
  const localPoints=points.map(point=>cadDraftLocalPoint(profile,point)!);
  if(cadSketchValidation(points)||cadSketchValidation(localPoints))throw Error('A split region exceeds supported contour limits.');
  const component:CadProfile={...structuredClone(profile),points:localPoints},q=cadDraftQuantities(component);
  if(!q.ok||q.areaM2<1e-8)throw Error('The cut would create an invalid or negligible region.');
  return {points,component,areaM2:q.areaM2};
 });
 const areaM2=regions.reduce((sum,region)=>sum+region.areaM2,0);
 if(regions.length<2||Math.abs(areaM2-quantity.areaM2)>Math.max(1e-7,quantity.areaM2*1e-8))throw Error('Split areas do not match the original area.');
 return {sourceId:source.id,sourceSignature:JSON.stringify(source),line:structuredClone(line),areaM2,regions};
}
