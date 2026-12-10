import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js';
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchClosure,cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadWallLoopClearArea} from '../modeling/cadWallFootprintArea';
import {cadDraftWallLoopProfile} from './cadDraftGeometry';
import {cadDraftWallNetwork} from './cadDraftWallNetwork';

export type CadDraftClearFloorRegion={points:CadSketchPoint[];holes:CadSketchPoint[][];label?:{number:number;point:CadSketchPoint}};
export type CadDraftClearFloor={regions:CadDraftClearFloorRegion[];areaM2:number;elevation:number};
/** Exact finite-footprint subtraction. Load this module on demand, not in the
 * viewport render loop. The independent area sweep checks the topology result. */
export function cadDraftClearFloor(components:readonly CadModelComponent[]):CadDraftClearFloor{
 const network=cadDraftWallNetwork(components);if(!network)throw Error('Valid coplanar walls are required.');
 const loop=cadDraftWallLoopProfile(components),{footprints,elevation}=network;
 const origin=network.edges[0]![0],reader=new GeoJSONReader(),writer=new GeoJSONWriter();
 const polygon=(points:readonly CadSketchPoint[])=>({type:'Polygon',coordinates:[[...points,points[0]!].map(point=>[point[0]-origin[0],point[1]-origin[1]])]});
 const ring=(value:unknown):CadSketchPoint[]|undefined=>{
  if(!Array.isArray(value))throw Error('Invalid clear-region ring.');
  const points:CadSketchPoint[]=[];
  for(const point of value){
   if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite))throw Error('Invalid clear-region coordinate.');
   const next:CadSketchPoint=[point[0]+origin[0],point[1]+origin[1]],last=points.at(-1);
   if(!last||Math.hypot(next[0]-last[0],next[1]-last[1])>1e-9)points.push(next);
  }
  if(points.length>1&&Math.hypot(points[0]![0]-points.at(-1)![0],points[0]![1]-points.at(-1)![1])<=1e-9)points.pop();
  // An overlay can leave a point-sized numerical ring along a coincident edge.
  // Only discard rings wholly inside the existing duplicate-point tolerance;
  // all other invalid contours still fail, followed by the independent area check.
  if(points.length&&points.every(point=>Math.hypot(point[0]-points[0]![0],point[1]-points[0]![1])<=1e-9))return;
  if(cadSketchValidation(points))throw Error('Clear region exceeds supported contour limits.');return points;
 };
 const readRegions=(geometry:unknown):CadDraftClearFloorRegion[]=>{
 const raw=writer.write(geometry) as {type?:unknown;coordinates?:unknown};
 const polygons=raw?.type==='Polygon'?[raw.coordinates]:raw?.type==='MultiPolygon'?raw.coordinates:undefined;
 if(!Array.isArray(polygons))throw Error('Unsupported clear-region topology.');
 return polygons.filter(item=>Array.isArray(item)&&item.length>0).flatMap(item=>{
  if(!Array.isArray(item))throw Error('Invalid clear-region polygon.');
  const points=ring(item[0]),holes=item.slice(1).map(ring).filter((points):points is CadSketchPoint[]=>points!==undefined);
  return points?[{points,holes}]:[];
 });
 };
 let faces:CadDraftClearFloorRegion[];
 if(loop)faces=[{points:loop.points,holes:[]}];
 else{
  const lines=reader.read({type:'MultiLineString',coordinates:network.edges.map(edge=>edge.map(point=>[point[0]-origin[0],point[1]-origin[1]]))});
  const polygonizer=new Polygonizer();polygonizer.add(UnaryUnionOp.union(lines));
  const iterator=polygonizer.getPolygons().iterator();faces=[];
  while(iterator.hasNext())faces.push(...readRegions(iterator.next()));
  if(!faces.length)throw Error('No closed wall regions.');
 }
 const bounds=(points:readonly CadSketchPoint[])=>[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
 const footprintBounds=footprints.map(bounds),regions:CadDraftClearFloorRegion[]=[];
 let expected=0;
 for(const face of faces){
  const box=bounds(face.points),nearby=footprints.filter((_,index)=>{const other=footprintBounds[index]!;return other[0]!<=box[2]!&&other[2]!>=box[0]!&&other[1]!<=box[3]!&&other[3]!>=box[1]!;});
  const area=cadWallLoopClearArea(face.points,nearby),holes=face.holes.map(hole=>cadWallLoopClearArea(hole,nearby));
  if(area===undefined||holes.some(area=>area===undefined))throw Error('Wall area could not be checked.');
  const clear=area-holes.reduce<number>((sum,area)=>sum+area!,0);if(clear<0)throw Error('Invalid clear area.');expected+=clear;
  if(clear===0)continue;
  const coordinates=[face.points,...face.holes].map(points=>[...points,points[0]!].map(point=>[point[0]-origin[0],point[1]-origin[1]]));
  let geometry=reader.read({type:'Polygon',coordinates});
  for(const footprint of nearby)geometry=OverlayOp.difference(geometry,reader.read(polygon(footprint)));
  regions.push(...readRegions(geometry));
 }
 const areaM2=regions.reduce((total,region)=>total+cadSketchClosure(region.points).areaM2!-region.holes.reduce((sum,hole)=>sum+cadSketchClosure(hole).areaM2!,0),0);
 if(!Number.isFinite(areaM2)||Math.abs(areaM2-expected)>Math.max(1e-7,expected*1e-8))throw Error('Clear-region topology does not match the independent area check.');
 return {regions:regions.map((region,index)=>{
  const geometry=reader.read({type:'Polygon',coordinates:[region.points,...region.holes].map(points=>[...points,points[0]!].map(point=>[point[0]-origin[0],point[1]-origin[1]]))});
  const point=InteriorPointArea.getInteriorPoint(geometry);
  return point?{...region,label:{number:index+1,point:[point.x+origin[0],point.y+origin[1]] as CadSketchPoint}}:region;
 }),areaM2,elevation};
}
