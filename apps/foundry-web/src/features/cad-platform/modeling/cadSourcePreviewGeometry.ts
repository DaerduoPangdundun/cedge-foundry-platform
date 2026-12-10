import type {CadSourceLine} from './cadModelingContracts';

/** Display-only OCS projection in original units. Native source modeling owns conversion and geometry validation. */
export function cadSourcePreviewGeometry(line:CadSourceLine):{points:Array<[number,number]>;closed:boolean;circle?:{center:[number,number];radius:number}}|undefined{
 const geometry=line.sourceGeometry;
 if(geometry?.type==='CIRCLE'&&geometry.coordinateSpace==='source_ocs'&&line.sourceCircle?.horizontal===true
  &&geometry.center.every(Number.isFinite)&&geometry.extrusion.every(Number.isFinite)&&geometry.extrusion[0]===0&&geometry.extrusion[1]===0&&geometry.extrusion[2]!==0&&Number.isFinite(geometry.radius)&&geometry.radius>0){
  const x=geometry.center[0]*(geometry.extrusion[2]>0?1:-1),y=geometry.center[1],r=geometry.radius;
  return {points:[[x-r,y-r],[x+r,y+r]],closed:true,circle:{center:[x,y],radius:r}};
 }
 if(geometry?.type==='LINE'&&geometry.coordinateSpace==='source_xyz'&&[...geometry.start,...geometry.end].every(Number.isFinite))
  return {points:[[geometry.start[0],geometry.start[1]],[geometry.end[0],geometry.end[1]]],closed:false};
 if(geometry?.type!=='LWPOLYLINE'||geometry.coordinateSpace!=='source_ocs'||geometry.points.length<2||geometry.points.length>257
  ||!geometry.points.every(point=>point.length===2&&point.every(Number.isFinite))||!geometry.extrusion.every(Number.isFinite)
  ||geometry.extrusion[0]!==0||geometry.extrusion[1]!==0||geometry.extrusion[2]===0||!Number.isFinite(geometry.elevation)
  ||line.sourceProfile?.curved!==false||line.sourceProfile.horizontal!==true)return;
 const sign=geometry.extrusion[2]>0?1:-1;
 return {points:geometry.points.map(([x,y])=>[sign*x,y]),closed:geometry.closed};
}
