import * as THREE from 'three';
import {SVGRenderer} from 'three/addons/renderers/SVGRenderer.js';
import {cadDefaultSceneColorManagement, type CadSceneColorManagement} from '../lighting/cadSceneLighting';

export interface CadViewportRenderer {
 vectorRendering?:boolean;
 shadowMap?:THREE.WebGLRenderer['shadowMap'];
 domElement:HTMLCanvasElement;
 outputColorSpace:string;
 setPixelRatio:(ratio:number)=>void;
 getPixelRatio:()=>number;
 setSize:(width:number,height:number,updateStyle?:boolean)=>void;
 setAnimationLoop:(callback:((time:number)=>void)|null)=>void;
 render:(scene:THREE.Scene,camera:THREE.Camera)=>void;
 dispose:()=>void;
 forceContextLoss:()=>void;
}

const toneMapping = {standard: THREE.LinearToneMapping, agx: THREE.AgXToneMapping, pbrNeutral: THREE.NeutralToneMapping};

export function cadSetViewportColorManagement(renderer: THREE.WebGLRenderer, settings: CadSceneColorManagement = cadDefaultSceneColorManagement) {
  renderer.toneMapping = settings.viewTransform === 'standard' && settings.exposure === 0 ? THREE.NoToneMapping : toneMapping[settings.viewTransform];
  renderer.toneMappingExposure = 2 ** settings.exposure;
}

/** The vector renderer shares the scene, camera, picking and navigation input surface. */
export function createCadViewportRenderer(vectorFallback=false):CadViewportRenderer{
 try{return new THREE.WebGLRenderer({antialias:true,alpha:true});}
 catch(error){
  try{return new THREE.WebGLRenderer({antialias:false,alpha:true,powerPreference:'low-power',failIfMajorPerformanceCaveat:false});}
  catch{if(!vectorFallback)throw error;}
 }
 const canvas=document.createElement('canvas'),vector=new SVGRenderer();
 vector.setQuality('high');
 Object.assign(vector.domElement.style,{position:'absolute',inset:'0',pointerEvents:'none'});
 const renderer:CadViewportRenderer={
  vectorRendering:true,domElement:canvas,outputColorSpace:THREE.SRGBColorSpace,
  setPixelRatio:()=>{},getPixelRatio:()=>1,
  setSize(width,height,updateStyle=true){
   canvas.width=width;canvas.height=height;
   if(updateStyle){canvas.style.width=`${width}px`;canvas.style.height=`${height}px`;}
   vector.setSize(width,height);
  },
  setAnimationLoop(callback){
   if(frame!==null)cancelAnimationFrame(frame);frame=null;
   active=callback;
   if(!callback)return;
   const tick=(time:number)=>{frame=null;if(disposed)return;callback(time);if(!disposed&&active===callback)frame=requestAnimationFrame(tick);};
   frame=requestAnimationFrame(tick);
  },
  render(scene,camera){
   if(disposed)return;
   if(canvas.parentElement&&vector.domElement.parentElement!==canvas.parentElement)canvas.parentElement.append(vector.domElement);
   const shaders:THREE.Object3D[]=[];
   scene.traverse(object=>{if(object instanceof THREE.Mesh&&object.material instanceof THREE.ShaderMaterial&&object.visible){shaders.push(object);object.visible=false;}});
   try{vector.render(scene,camera);}finally{for(const object of shaders)object.visible=true;}
  },
  dispose(){disposed=true;active=null;if(frame!==null)cancelAnimationFrame(frame);frame=null;vector.domElement.remove();},
  forceContextLoss:()=>{}
 };
 let frame:number|null=null,disposed=false,active:((time:number)=>void)|null=null;
 return renderer;
}
