/** Scalar-only display precision gates shared by tuple and direct-buffer materialization. */
export type CadSourceMetreCoordinate=(index:number,axis:number)=>number;
export function triangleHasArea(ax:number,ay:number,az:number,bx:number,by:number,bz:number,cx:number,cy:number,cz:number):boolean{
 const abx=bx-ax,aby=by-ay,abz=bz-az,acx=cx-ax,acy=cy-ay,acz=cz-az;
 const scale=Math.max(Math.abs(abx),Math.abs(aby),Math.abs(abz),Math.abs(acx),Math.abs(acy),Math.abs(acz));
 if(!(scale>0)||!Number.isFinite(scale))return false;
 const ux=abx/scale,uy=aby/scale,uz=abz/scale,vx=acx/scale,vy=acy/scale,vz=acz/scale;
 return uy*vz-uz*vy!==0||uz*vx-ux*vz!==0||ux*vy-uy*vx!==0;
}

function area(at:CadSourceMetreCoordinate,a:number,b:number,c:number,f32=false):boolean{
 return f32?triangleHasArea(Math.fround(at(a,0)),Math.fround(at(a,1)),Math.fround(at(a,2)),Math.fround(at(b,0)),Math.fround(at(b,1)),Math.fround(at(b,2)),Math.fround(at(c,0)),Math.fround(at(c,1)),Math.fround(at(c,2))):triangleHasArea(at(a,0),at(a,1),at(a,2),at(b,0),at(b,1),at(b,2),at(c,0),at(c,1),at(c,2));
}
/** Same raw-degenerate policy, double/F32 area checks, edge checks and error ordering as the existing source adapter. */
export function cadValidateSourceMeshPrecision(coords:readonly number[],indices:readonly number[],at:CadSourceMetreCoordinate,filledFace=false):void{
 if(filledFace&&(!area(at,0,1,2)||!area(at,0,1,2,true)))throw Error('A source filled triangle loses display area at supported precision.');
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2],ai=a*3,bi=b*3,ci=c*3;
  if(triangleHasArea(coords[ai],coords[ai+1],coords[ai+2],coords[bi],coords[bi+1],coords[bi+2],coords[ci],coords[ci+1],coords[ci+2])&&(!area(at,a,b,c)||!area(at,a,b,c,true)))throw Error('A source mesh triangle loses display area at supported precision.');
 }
 for(let t=0;t<indices.length;t+=3)for(let i=0;i<3;i++){
  const a=indices[t+i],b=indices[t+(i+1)%3];let different=false,same32=true;
  for(let axis=0;axis<3;axis++){const av=at(a,axis),bv=at(b,axis);if(av!==bv)different=true;if(Math.fround(av)!==Math.fround(bv))same32=false;}
  if(different&&same32)throw Error('A source mesh edge exceeds display precision.');
 }
}
