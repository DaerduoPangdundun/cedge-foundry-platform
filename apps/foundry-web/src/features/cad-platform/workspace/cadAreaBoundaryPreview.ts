import type {CadAreaBoundaryPresentation} from '../../../shared/cad-preview/contracts';
import type {readCadAreaOriginalEvidence} from '../native/cadMcpAreaEvidence';
import {record} from '../workflow/domain/value';

type Point=[number,number];
export function cadAreaBoundaryPreview(evidence:Awaited<ReturnType<typeof readCadAreaOriginalEvidence>>,spaceId:string):CadAreaBoundaryPresentation{
 const fail=():never=>{throw Error('Original area boundary cannot be located in this drawing.');};
 const sourceSha256=evidence.source.sourceSha256;
 if(typeof sourceSha256!=='string'||!/^[a-f0-9]{64}$/u.test(sourceSha256)||evidence.table!=='spaces'||evidence.evidenceDelivery.complete!==true
  ||evidence.records.length!==1||evidence.records[0]?.spaceId!==spaceId||!/^cad-space:[a-f0-9]{32}$/u.test(spaceId))return fail();
 const original=record(JSON.parse(evidence.records[0].identityEvidenceJson)),boundary=record(original.boundaryEvidence);
 if(original.sourceSha256!==sourceSha256||boundary.coordinatePlane!=='horizontal_XY_candidate'||!Array.isArray(boundary.outerPoints)
  ||!Array.isArray(boundary.holePoints)||!Array.isArray(boundary.syntheticClosureEdges))return fail();
 let count=0;
 const bounds:CadAreaBoundaryPresentation['bounds']=[Infinity,Infinity,-Infinity,-Infinity];
 const point=(input:unknown):Point=>{
  if(!Array.isArray(input)||input.length!==2||input.some(n=>typeof n!=='number'||!Number.isFinite(n))||++count>20_000)return fail();
  const [x,y]=input;bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);return [x,y];
 };
 const path=(points:Point[])=>points.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' ');
 const rings=[boundary.outerPoints,...boundary.holePoints].map(ring=>{
  if(!Array.isArray(ring)||ring.length<3)return fail();
  return path(ring.map(point))+' Z';
 });
 const closures=boundary.syntheticClosureEdges.map(edge=>{
  if(!Array.isArray(edge)||edge.length!==4)return fail();
  return path([point(edge.slice(0,2)),point(edge.slice(2))]);
 });
 if(!bounds.every(Number.isFinite)||bounds[0]===bounds[2]||bounds[1]===bounds[3])return fail();
 return {spaceId,sourceSha256,bounds,rings,closures};
}
