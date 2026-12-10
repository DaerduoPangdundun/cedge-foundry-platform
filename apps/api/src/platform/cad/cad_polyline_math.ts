import {finiteModelPoint,type CadModelPoint} from './cad_source_model_geometry.js';

const dot=(a:CadModelPoint,b:CadModelPoint)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:CadModelPoint,b:CadModelPoint):CadModelPoint=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

export function cadPolylineFrame(extrusion:unknown){
  const value=extrusion===undefined?[0,0,1]:extrusion;
  if(!finiteModelPoint(value))return;
  const length=Math.hypot(...value);
  if(!Number.isFinite(length)||length===0)return;
  const normal:CadModelPoint=[value[0]/length,value[1]/length,value[2]/length];
  const xAxis=cross(Math.abs(normal[0])<1/64&&Math.abs(normal[1])<1/64?[0,1,0]:[0,0,1],normal);
  const lateral=Math.hypot(...xAxis);
  const x:CadModelPoint=[xAxis[0]/lateral,xAxis[1]/lateral,xAxis[2]/lateral],y=cross(normal,x);
  return {
    toLocal:(point:CadModelPoint):CadModelPoint=>[dot(point,x),dot(point,y),dot(point,normal)],
    toWorld:([a,b,c]:CadModelPoint):CadModelPoint=>[
      a*x[0]+b*y[0]+c*normal[0],a*x[1]+b*y[1]+c*normal[1],a*x[2]+b*y[2]+c*normal[2],
    ],
  };
}

export function cadBulgeArc(edge:{start:CadModelPoint;end:CadModelPoint;bulge:number}){
  const {start,end,bulge}=edge,dx=end[0]-start[0],dy=end[1]-start[1];
  const offset=(1/bulge-bulge)/4;
  const center:CadModelPoint=[start[0]+dx/2-dy*offset,start[1]+dy/2+dx*offset,start[2]];
  return {center,radius:Math.hypot(start[0]-center[0],start[1]-center[1]),sweep:4*Math.atan(bulge)};
}

