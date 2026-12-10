import * as THREE from "three";
import {cadCameraSpan,type CadViewportCamera} from "./cadViewportCamera";
export type CadGridPlane="XY"|"XZ"|"YZ";
export function cadGridPlane(camera:CadViewportCamera,target:THREE.Vector3):CadGridPlane{
 if(!(camera instanceof THREE.OrthographicCamera))return "XY";
 const direction=camera.position.clone().sub(target).normalize();return Math.abs(direction.y)>.9999?"XZ":Math.abs(direction.x)>.9999?"YZ":"XY";
}
function planeFrame(plane:CadGridPlane){return plane==="XZ"?[new THREE.Vector3(0,1,0),new THREE.Vector3(1,0,0),new THREE.Vector3(0,0,1)]:plane==="YZ"?[new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0),new THREE.Vector3(0,0,1)]:[new THREE.Vector3(0,0,1),new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0)];}
export function cadGridScale(camera:CadViewportCamera,target:THREE.Vector3,height:number,plane:CadGridPlane){
 const [normal]=planeFrame(plane),worldPlane=new THREE.Plane(normal,0),ray=new THREE.Raycaster(),a=new THREE.Vector3(),b=new THREE.Vector3();
 ray.setFromCamera(new THREE.Vector2(0,0),camera);const hitA=ray.ray.intersectPlane(worldPlane,a);ray.setFromCamera(new THREE.Vector2(0,2/Math.max(height,1)),camera);const hitB=ray.ray.intersectPlane(worldPlane,b);
 // Coplanar rays can both hit the camera origin and produce a zero screen scale.
 const projectedPixel = hitA && hitB ? a.distanceTo(b) : 0;
 const pixel = projectedPixel > 0 && Number.isFinite(projectedPixel)
  ? projectedPixel : cadCameraSpan(camera, target) / Math.max(height, 1);
 const power = Math.log10(Math.max(pixel * 32, 1e-7));
 return {unit:10**Math.floor(power),transition:power-Math.floor(power)};
}
/** Infinite projected grid: actual world-plane depth, screen-stable AA and no near-camera fade. */
export function createCadViewportGrid(vectorRendering=false){
 const vector=vectorRendering?createVectorGrid():null;
 const material=new THREE.ShaderMaterial({transparent:true,depthTest:true,depthWrite:false,toneMapped:false,uniforms:{
  ink:{value:new THREE.Vector3(.16,.16,.16)},strength:{value:new THREE.Vector3(.15,.26,.34)},inverseProjection:{value:new THREE.Matrix4()},cameraWorld:{value:new THREE.Matrix4()},viewProjection:{value:new THREE.Matrix4()},normal:{value:new THREE.Vector3(0,0,1)},axisU:{value:new THREE.Vector3(1,0,0)},axisV:{value:new THREE.Vector3(0,1,0)},cameraPositionWorld:{value:new THREE.Vector3()},unit:{value:1},transition:{value:0},fadeDistance:{value:100},pixelRatio:{value:1}
 },vertexShader:`varying vec2 ndc;void main(){ndc=position.xy;gl_Position=vec4(position.xy,0.0,1.0);}`,
 fragmentShader:`precision highp float;
 varying vec2 ndc;uniform mat4 inverseProjection,cameraWorld,viewProjection;uniform vec3 normal,axisU,axisV,cameraPositionWorld,ink,strength;uniform float unit,transition,fadeDistance,pixelRatio;
 float lineAt(vec2 coordinate,float spacing){vec2 p=coordinate/spacing;vec2 derivative=max(fwidth(p)*pixelRatio,vec2(0.000001));vec2 distanceToLine=abs(fract(p-0.5)-0.5)/derivative;float cellPixels=1.0/max(derivative.x,derivative.y);return (1.0-min(min(distanceToLine.x,distanceToLine.y),1.0))*smoothstep(2.0,8.0,cellPixels);}
 void main(){vec4 a=inverseProjection*vec4(ndc,-1.0,1.0),b=inverseProjection*vec4(ndc,1.0,1.0);a/=a.w;b/=b.w;a=cameraWorld*a;b=cameraWorld*b;vec3 direction=normalize(b.xyz-a.xyz);float denominator=dot(direction,normal);if(abs(denominator)<0.000001)discard;float t=-dot(a.xyz,normal)/denominator;if(t<=0.0)discard;vec3 world=a.xyz+direction*t;vec4 clip=viewProjection*vec4(world,1.0);float depth=clip.z/clip.w*0.5+0.5;if(depth<0.0||depth>1.0)discard;gl_FragDepth=depth;
 vec2 coordinate=vec2(dot(world,axisU),dot(world,axisV));float fine=lineAt(coordinate,unit)*strength.x*(1.0-transition);float middle=lineAt(coordinate,unit*10.0)*mix(strength.y,strength.x,transition);float major=lineAt(coordinate,unit*100.0)*strength.z;float alpha=max(fine,max(middle,major));float fade=1.0-smoothstep(fadeDistance*0.55,fadeDistance,length(world-cameraPositionWorld));alpha*=fade;if(alpha<0.005)discard;gl_FragColor=vec4(ink,alpha);
 #include <colorspace_fragment>
 }`});
 const mesh=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);mesh.frustumCulled=false;mesh.renderOrder=10;
 const axisGeometry=new THREE.BufferGeometry(),axisMaterial=new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.9,depthTest:true,depthWrite:false,toneMapped:false}),axes=new THREE.LineSegments(axisGeometry,axisMaterial);
 axes.renderOrder=11;
 const positions=new THREE.Float32BufferAttribute(new Float32Array(18),3);axisGeometry.setAttribute("position",positions);axisGeometry.setAttribute("color",new THREE.Float32BufferAttribute([0x9b4949,0x6f8a42,0x4f6f9d].flatMap(hex=>{const color=new THREE.Color(hex);return [...color.toArray(),...color.toArray()];}),3));
 let extent=0;
 return {mesh,axes,vectors:vector?.root,update(camera:CadViewportCamera,target:THREE.Vector3,height:number,pixelRatio:number,showGrid:boolean,showAxes:boolean,appearance:"light"|"dark"="light",fixedPlane?:CadGridPlane,gridStep?:number){
  camera.updateMatrixWorld(true);const plane=fixedPlane??cadGridPlane(camera,target),[n,u,v]=planeFrame(plane),scale=cadGridScale(camera,target,height,plane),uniforms=material.uniforms;
  if(gridStep!==undefined&&Number.isFinite(gridStep)&&gridStep>0){scale.unit=gridStep;scale.transition=0;}
  uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);uniforms.cameraWorld.value.copy(camera.matrixWorld);uniforms.viewProjection.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);uniforms.normal.value.copy(n);uniforms.axisU.value.copy(u);uniforms.axisV.value.copy(v);uniforms.cameraPositionWorld.value.copy(camera.position);uniforms.unit.value=scale.unit;uniforms.transition.value=scale.transition;uniforms.pixelRatio.value=pixelRatio;
  uniforms.strength.value.set(...(appearance==="dark"?[.22,.42,.46] as const:[.15,.26,.34] as const));
  const span=cadCameraSpan(camera,target);uniforms.fadeDistance.value=Math.max(span*40,camera.position.distanceTo(target)*8,Math.abs(camera.position.dot(n))*20,.1);mesh.visible=showGrid&&!vector;axes.visible=showAxes&&!vector;
  vector?.update(target,u,v,span,scale.unit,showGrid,showAxes,appearance);
  const next=10**Math.ceil(Math.log10(Math.max(span*20,target.length()*2,10)));if(next!==extent){extent=next;positions.set([-extent,0,0,extent,0,0,0,-extent,0,0,extent,0,0,0,-extent,0,0,extent]);positions.needsUpdate=true;axisGeometry.computeBoundingSphere();}
  return {plane,unit:scale.unit};
 },dispose(){mesh.geometry.dispose();material.dispose();axisGeometry.dispose();axisMaterial.dispose();vector?.dispose();}};
}

function createVectorGrid(){
 const root=new THREE.Group(),minorGeometry=new THREE.BufferGeometry(),majorGeometry=new THREE.BufferGeometry();
 const minorMaterial=new THREE.LineBasicMaterial({color:0xe5e9ed}),majorMaterial=new THREE.LineBasicMaterial({color:0xd5dde5});
 const minor=new THREE.LineSegments(minorGeometry,minorMaterial),major=new THREE.LineSegments(majorGeometry,majorMaterial);
 minor.renderOrder=-100;major.renderOrder=-99;root.add(minor,major);
 const axes=[0x9b4949,0x6f8a42,0x4f6f9d].map(color=>{
  const line=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color}));line.renderOrder=-90;root.add(line);return line;
 });
 let previous='';
 return {root,update(target:THREE.Vector3,u:THREE.Vector3,v:THREE.Vector3,span:number,step:number,showGrid:boolean,showAxes:boolean,appearance:'light'|'dark'){
  root.visible=showGrid||showAxes;minor.visible=showGrid;major.visible=showGrid;for(const axis of axes)axis.visible=showAxes;
  minorMaterial.color.setHex(appearance==='dark'?0x35424d:0xe5e9ed);majorMaterial.color.setHex(appearance==='dark'?0x506171:0xd5dde5);
  const half=Math.min(100,Math.max(10,Math.ceil(span*2/step))),cu=Math.round(target.dot(u)/step),cv=Math.round(target.dot(v)/step);
  const key=[...u.toArray(),...v.toArray(),step,half,cu,cv].join(',');if(key===previous)return;previous=key;
  const fine:THREE.Vector3[]=[],coarse:THREE.Vector3[]=[];
  const point=(a:number,b:number)=>u.clone().multiplyScalar(a*step).addScaledVector(v,b*step);
  for(let index=-half;index<=half;index++){
   const a=cu+index,b=cv+index;
   (a%5===0?coarse:fine).push(point(a,cv-half),point(a,cv+half));
   (b%5===0?coarse:fine).push(point(cu-half,b),point(cu+half,b));
  }
  minorGeometry.setFromPoints(fine);majorGeometry.setFromPoints(coarse);
  const extent=Math.max(Math.abs(cu),Math.abs(cv),half)*step*2;
  axes.forEach((axis,index)=>{const first=new THREE.Vector3(),last=new THREE.Vector3();first.setComponent(index,-extent);last.setComponent(index,extent);axis.geometry.setFromPoints([first,last]);});
 },dispose(){minorGeometry.dispose();majorGeometry.dispose();minorMaterial.dispose();majorMaterial.dispose();for(const axis of axes){axis.geometry.dispose();axis.material.dispose();}}};
}
