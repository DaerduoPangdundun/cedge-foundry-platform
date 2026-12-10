import * as THREE from 'three';

/** Canvas-local CSS pixels. width/height describe the viewport, not the box. */
export interface CadViewportBoxRect {left:number;top:number;right:number;bottom:number;width:number;height:number}
export function cadNormalizeViewportBoxRect(rect:CadViewportBoxRect):CadViewportBoxRect|null {
 if(![rect.left,rect.top,rect.right,rect.bottom,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0)return null;
 const left=Math.max(0,Math.min(rect.left,rect.right)),right=Math.min(rect.width,Math.max(rect.left,rect.right));
 const top=Math.max(0,Math.min(rect.top,rect.bottom)),bottom=Math.min(rect.height,Math.max(rect.top,rect.bottom));
 return left<=right&&top<=bottom?{left,top,right,bottom,width:rect.width,height:rect.height}:null;
}
const polygonDistance=(input:Float64Array,offset:number,plane:number,left:number,right:number,top:number,bottom:number)=>plane<6?distance(input[offset],input[offset+1],input[offset+2],input[offset+3],plane):plane===6?input[offset]-left*input[offset+3]:plane===7?right*input[offset+3]-input[offset]:plane===8?input[offset+1]-bottom*input[offset+3]:top*input[offset+3]-input[offset+1];
const finiteClip=(p:THREE.Vector4)=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)&&Number.isFinite(p.w);
const distance=(x:number,y:number,z:number,w:number,plane:number)=>plane===0?w+x:plane===1?w-x:plane===2?w+y:plane===3?w-y:plane===4?w+z:w-z;
/** Constant scratch per query object, no per-triangle arrays or geometry mutation.
 * Through selection: clips geometry but deliberately does not resolve occlusion. */
export function cadCreateViewportBoxGeometry(camera:THREE.Camera,worldMatrix:THREE.Matrix4,rect:CadViewportBoxRect) {
 camera.updateWorldMatrix(true,false);
 const region=cadNormalizeViewportBoxRect(rect),matrix=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(worldMatrix);
 const first=new Float64Array(64),second=new Float64Array(64),p=new THREE.Vector4(),q=new THREE.Vector4();
 const project=(value:THREE.Vector3,out:THREE.Vector4)=>{out.set(value.x,value.y,value.z,1).applyMatrix4(matrix);return finiteClip(out);};
 const point=(value:THREE.Vector3,radius=3)=>{
  if(!region||!Number.isFinite(radius)||radius<0||!project(value,p)||p.w<=0)return false;
  for(let plane=0;plane<6;plane++)if(distance(p.x,p.y,p.z,p.w,plane)<0)return false;
  const x=(p.x/p.w+1)*region.width/2,y=(1-p.y/p.w)*region.height/2;
  return x+radius>=region.left&&x-radius<=region.right&&y+radius>=region.top&&y-radius<=region.bottom;
 };
 const segment=(a:THREE.Vector3,b:THREE.Vector3,radius=0)=>{
  if(!region||!Number.isFinite(radius)||radius<0||!project(a,p)||!project(b,q))return false;
  let low=0,high=1;
  for(let plane=0;plane<6;plane++){
   const av=distance(p.x,p.y,p.z,p.w,plane),bv=distance(q.x,q.y,q.z,q.w,plane);
   if(!Number.isFinite(av)||!Number.isFinite(bv)||av<0&&bv<0)return false;
   if((av<0)!==(bv<0)){const t=av/(av-bv);if(av<0)low=Math.max(low,t);else high=Math.min(high,t);}
  }
  if(low>high)return false;
  const aw=p.w+(q.w-p.w)*low,bw=p.w+(q.w-p.w)*high;if(aw<=0||bw<=0)return false;
  const ax=((p.x+(q.x-p.x)*low)/aw+1)*region.width/2,ay=(1-(p.y+(q.y-p.y)*low)/aw)*region.height/2;
  const bx=((p.x+(q.x-p.x)*high)/bw+1)*region.width/2,by=(1-(p.y+(q.y-p.y)*high)/bw)*region.height/2;
  if(!Number.isFinite(ax)||!Number.isFinite(ay)||!Number.isFinite(bx)||!Number.isFinite(by))return false;
  low=0;high=1;
  for(let plane=0;plane<4;plane++){
   const av=plane===0?ax-region.left+radius:plane===1?region.right+radius-ax:plane===2?ay-region.top+radius:region.bottom+radius-ay;
   const bv=plane===0?bx-region.left+radius:plane===1?region.right+radius-bx:plane===2?by-region.top+radius:region.bottom+radius-by;
   if(av<0&&bv<0)return false;
   if((av<0)!==(bv<0)){const t=av/(av-bv);if(av<0)low=Math.max(low,t);else high=Math.min(high,t);}
   if(low>high)return false;
  }
  return true;
 };
 const triangle=(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3)=>{
  if(!region)return false;
  let input=first,output=second,count=3;
  if(!project(a,p))return false;p.toArray(input,0);if(!project(b,p))return false;p.toArray(input,4);if(!project(c,p))return false;p.toArray(input,8);
  const left=region.left/region.width*2-1,right=region.right/region.width*2-1,top=1-region.top/region.height*2,bottom=1-region.bottom/region.height*2;
  for(let plane=0;plane<10;plane++){
   if(!count)return false;
   // Frustum-clipped nonzero projected area is required for a genuine filled face.
   // Test before box clipping so a boundary-only box contact remains inclusive.
   if(plane===6){let area=0;const x0=input[0]/input[3],y0=input[1]/input[3];if(!Number.isFinite(x0)||!Number.isFinite(y0)||input[3]<=0)return false;
    for(let i=1;i<count-1;i++){const j=i*4,k=j+4;if(input[j+3]<=0||input[k+3]<=0)return false;area+=(input[j]/input[j+3]-x0)*(input[k+1]/input[k+3]-y0)-(input[j+1]/input[j+3]-y0)*(input[k]/input[k+3]-x0);}
    if(!Number.isFinite(area)||area===0)return false;
   }
   let next=0;
   for(let i=0;i<count;i++){
    const current=i*4,previous=((i+count-1)%count)*4,av=polygonDistance(input,previous,plane,left,right,top,bottom),bv=polygonDistance(input,current,plane,left,right,top,bottom);
    if(av<0&&bv>0||av>0&&bv<0){const t=av/(av-bv);for(let axis=0;axis<4;axis++)output[next*4+axis]=input[previous+axis]+(input[current+axis]-input[previous+axis])*t;next++;}
    if(bv>=0){for(let axis=0;axis<4;axis++)output[next*4+axis]=input[current+axis];next++;}
   }
   count=next;const swap=input;input=output;output=swap;
  }
  return count>0;
 };
 return {point,segment,triangle};
}
export function cadViewportBoxTriangle(camera:THREE.Camera,worldMatrix:THREE.Matrix4,a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3,rect:CadViewportBoxRect){return cadCreateViewportBoxGeometry(camera,worldMatrix,rect).triangle(a,b,c);}
export function cadViewportBoxSegment(camera:THREE.Camera,worldMatrix:THREE.Matrix4,a:THREE.Vector3,b:THREE.Vector3,rect:CadViewportBoxRect,radius=0){return cadCreateViewportBoxGeometry(camera,worldMatrix,rect).segment(a,b,radius);}
export function cadViewportBoxPoint(camera:THREE.Camera,worldMatrix:THREE.Matrix4,p:THREE.Vector3,rect:CadViewportBoxRect,radius=3){return cadCreateViewportBoxGeometry(camera,worldMatrix,rect).point(p,radius);}

/** The caller supplies accepted, Local/hidden-filtered logical mesh targets. Aggregate
 * visibility is intentionally not consulted: logical targets may have a hidden parent. */
export function cadViewportBoxMesh(camera:THREE.Camera,mesh:THREE.Mesh,rect:CadViewportBoxRect):boolean {
 const region=cadNormalizeViewportBoxRect(rect),geometry=mesh.geometry,positions=geometry.getAttribute('position');if(!region||!positions||positions.itemSize<3)return false;
 mesh.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
 if(!geometry.boundingBox)geometry.computeBoundingBox();
 const box=geometry.boundingBox;
 if(box&&!box.isEmpty()){
  const matrix=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld),corner=new THREE.Vector4();let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,cullable=true;
  for(let i=0;i<8;i++){corner.set(i&1?box.max.x:box.min.x,i&2?box.max.y:box.min.y,i&4?box.max.z:box.min.z,1).applyMatrix4(matrix);if(!finiteClip(corner)||corner.w<=0){cullable=false;break;}const x=(corner.x/corner.w+1)*region.width/2,y=(1-corner.y/corner.w)*region.height/2;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  const padding=32*Number.EPSILON*Math.max(1,Math.abs(left),Math.abs(right),Math.abs(top),Math.abs(bottom),region.width,region.height);
  if(cullable&&(right+padding<region.left||left-padding>region.right||bottom+padding<region.top||top-padding>region.bottom))return false;
 }
 const query=cadCreateViewportBoxGeometry(camera,mesh.matrixWorld,region),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),index=geometry.getIndex(),count=index?.count??positions.count;
 const start=Math.max(0,Math.ceil(geometry.drawRange.start)),end=Math.min(count,geometry.drawRange.start+geometry.drawRange.count);
 for(let i=start;i+2<end;i+=3){const ai=index?index.getX(i):i,bi=index?index.getX(i+1):i+1,ci=index?index.getX(i+2):i+2;
  if(!Number.isSafeInteger(ai)||!Number.isSafeInteger(bi)||!Number.isSafeInteger(ci)||ai<0||bi<0||ci<0||ai>=positions.count||bi>=positions.count||ci>=positions.count)continue;
  a.fromBufferAttribute(positions,ai);b.fromBufferAttribute(positions,bi);c.fromBufferAttribute(positions,ci);if(query.triangle(a,b,c))return true;
 }
 return false;
}
