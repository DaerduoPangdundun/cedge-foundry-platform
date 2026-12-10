import type {CadDrawingPoint as Point} from './cadDrawingDocument';

/** Distance to the conservative affine text-layout quad. Character ink keeps
 * its normal font rendering inside this interaction target. */
export function cadDrawingTextQuadDistance(quad:readonly Point[],point:Point):number{
 let positive=false,negative=false,distance=Infinity;
 for(let index=0;index<quad.length;index++){
  const a=quad[index]!,b=quad[(index+1)%quad.length]!,dx=b[0]-a[0],dy=b[1]-a[1],px=point[0]-a[0],py=point[1]-a[1],length=Math.hypot(dx,dy);
  if(length===0){distance=Math.min(distance,Math.hypot(px,py));continue;}
  const ux=dx/length,uy=dy/length,cross=ux*py-uy*px;
  positive ||= cross>0;negative ||= cross<0;
  const projection=Math.max(0,Math.min(length,px*ux+py*uy));
  distance=Math.min(distance,Math.hypot(px-projection*ux,py-projection*uy));
 }
 const first=quad[0],second=quad[1],last=quad[quad.length-1];
 if(!first||!second||!last)return distance;
 const ux=second[0]-first[0],uy=second[1]-first[1],vx=last[0]-first[0],vy=last[1]-first[1],uLength=Math.hypot(ux,uy),vLength=Math.hypot(vx,vy);
 const nondegenerate=uLength>0&&vLength>0&&(ux/uLength*(vy/vLength)-uy/uLength*(vx/vLength))!==0;
 return nondegenerate&&!(positive&&negative)?0:distance;
}
