import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js';
import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftEditableProfile} from './cadDraftEditableProfile';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import type {CadDraftBisect} from './cadDraftBisect';
export type CadDraftKnifePath=readonly CadSketchPoint[];
export type CadDraftKnife=CadDraftBisect & {path:CadDraftKnifePath};

/** Node finite cut segments against the original boundary, then retain every
 * interior face. Never extend a segment or bridge disconnected regions. */
export function cadDraftKnife(source:CadModelComponent,path:CadDraftKnifePath):CadDraftKnife{
 const profile=source.kind==='profile_extrusion'?source:cadDraftEditableProfile(source),outline=profile&&cadDraftPath(profile)?.outline,q=profile&&cadDraftQuantities(profile);
 if(!profile||!outline||!q?.ok||cadDraftValidate(profile)||cadSketchValidation(outline)||!Number.isFinite(profile.height)||profile.height<.001||profile.height>100000||!Number.isFinite(profile.base)||Math.abs(profile.base)>100000)throw Error('Select a valid horizontal floor profile.');
 if(!Array.isArray(path)||path.length<2||path.length>32||path.some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isFinite(n)||Math.abs(n)>100000)))throw Error('Use 2 to 32 valid cut points.');
 if(path.some((p,i)=>i>0&&Math.hypot(p[0]-path[i-1]![0],p[1]-path[i-1]![1])<.001))throw Error('Cut segments must be at least 1 mm long.');
 const origin=outline[0]!,local=(p:CadSketchPoint):CadSketchPoint=>[p[0]-origin[0],p[1]-origin[1]],ring=outline.map(local),reader=new GeoJSONReader(),writer=new GeoJSONWriter();
 const polygon=reader.read({type:'Polygon',coordinates:[[...ring,ring[0]!]]}),boundary=reader.read({type:'LineString',coordinates:[...ring,ring[0]!]}),cut=reader.read({type:'LineString',coordinates:path.map(local)});
 const graph=OverlayOp.union(boundary,cut),polygonizer=new Polygonizer();polygonizer.add(graph);
 const regions:CadDraftBisect['regions']=[],tolerance=Math.max(1e-12,Number.EPSILON*32*Math.max(1,...outline.flat().map(Math.abs)));
 for(const iterator=polygonizer.getPolygons().iterator();iterator.hasNext();){
  const face=iterator.next(),area=face.getArea();if(!Number.isFinite(area))throw Error('Invalid cut face area.');if(area<=0)continue;
  const inside=(OverlayOp.intersection(polygon,face) as {getArea():number}).getArea();if(!Number.isFinite(inside))throw Error('Invalid cut intersection.');if(Math.abs(inside-area)>Math.max(1e-9,area*1e-9))continue;
  if(area<1e-8)throw Error('The cut creates a negligible interior region.');
  const raw=writer.write(face) as {type?:unknown;coordinates?:unknown};
  if(raw.type!=='Polygon'||!Array.isArray(raw.coordinates)||raw.coordinates.length!==1)throw Error('This cut produces a hole that the editable profile cannot represent.');
  const vertices=raw.coordinates[0];if(!Array.isArray(vertices))throw Error('Invalid cut topology.');
  const points:CadSketchPoint[]=[];
  for(const vertex of vertices){
   if(!Array.isArray(vertex)||vertex.length!==2||!vertex.every(Number.isFinite))throw Error('Invalid cut vertex.');
   const world:CadSketchPoint=[origin[0]+vertex[0],origin[1]+vertex[1]],original=outline.find(p=>Math.hypot(p[0]-world[0],p[1]-world[1])<=tolerance),point:CadSketchPoint=original?[...original]:world;
   if(!points.length||Math.hypot(point[0]-points.at(-1)![0],point[1]-points.at(-1)![1])>tolerance)points.push(point);
  }
  if(points.length>1&&Math.hypot(points[0]![0]-points.at(-1)![0],points[0]![1]-points.at(-1)![1])<=tolerance)points.pop();
  const localPoints=points.map(p=>cadDraftLocalPoint(profile,p));if(localPoints.some(p=>!p)||cadSketchValidation(points)||cadSketchValidation(localPoints as CadSketchPoint[]))throw Error('Unsupported cut contour.');
  const component:CadProfile={...structuredClone(profile),points:localPoints as CadSketchPoint[]},quantity=cadDraftQuantities(component);
  if(!quantity.ok||quantity.areaM2<1e-8||cadDraftValidate(component))throw Error('Invalid cut region.');
  regions.push({points,component,areaM2:quantity.areaM2});if(regions.length>100)throw Error('Too many cut regions.');
 }
 const areaM2=regions.reduce((sum,r)=>sum+r.areaM2,0);
 if(regions.length<2||Math.abs(areaM2-q.areaM2)>Math.max(1e-7,q.areaM2*1e-8))throw Error('The finite cut must divide the full region without losing area.');
 return {sourceId:source.id,sourceSignature:JSON.stringify(source),path:structuredClone(path),line:[[path[0]![0],path[0]![1]],[path.at(-1)![0],path.at(-1)![1]]],areaM2,regions};
}
