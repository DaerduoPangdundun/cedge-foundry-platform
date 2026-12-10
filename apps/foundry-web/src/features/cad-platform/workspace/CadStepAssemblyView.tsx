import {useEffect,useRef} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createCadViewportRenderer} from '../viewport/cadViewportRenderer';
import {cadMeshGeometry} from '../viewport/cadViewportMeshGeometry';
import type {CadModelMesh} from '../modeling/cadModelingContracts';

type XYZ=[number,number,number];
export type StepPart={name:string;color:XYZ;opacity:number;mesh:CadModelMesh;edges3d:XYZ[][];markings:XYZ[][][];
  colorRanges?:[number,number,...XYZ][];referenceSurface?:boolean};
type SurfaceText={text:string;height:number;x:number;y:number;z:number};
export function CadStepAssemblyView({parts,annotations,meshUnits}:{parts:StepPart[];annotations:SurfaceText[];meshUnits?:'m'}){
  const container=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const host=container.current!;
    const renderer=createCadViewportRenderer();renderer.setPixelRatio(Math.min(devicePixelRatio,2));host.append(renderer.domElement);
    const scene=new THREE.Scene();scene.background=new THREE.Color(0xf4f5f1);
    const bounds=new THREE.Box3();
    for(const part of parts){
      const metal=/^(terminal-|mount-screw-|contact-|insert-|fix-|seal-)/.test(part.name);
      const clear=part.opacity<.999;
      const surface=(rgb:XYZ)=>new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(...rgb,THREE.SRGBColorSpace),
        opacity:part.opacity,transparent:clear,depthWrite:!clear,side:part.referenceSurface?THREE.DoubleSide:THREE.FrontSide,
        roughness:clear?.22:metal?.35:.48,metalness:metal?.45:0,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
      const geometry=cadMeshGeometry(part.mesh),base=surface(part.color),ranges=part.colorRanges;
      if(meshUnits==='m')geometry.scale(1000,1000,1000);
      const materials=[base];
      if(ranges?.length&&geometry.index){
        let endIndex=0;
        for(const [first,last,r,g,b] of ranges){
          const start=first*3,count=(last-first)*3;
          if(start>endIndex)geometry.addGroup(endIndex,start-endIndex,0);
          geometry.addGroup(start,count,materials.length);
          materials.push(surface([r,g,b]));endIndex=start+count;
        }
        if(endIndex<geometry.index.count)geometry.addGroup(endIndex,geometry.index.count-endIndex,0);
      }
      const body=new THREE.Mesh(geometry,materials.length>1?materials:base);
      body.name=part.name;scene.add(body);bounds.expandByObject(body);
      const coords:number[]=[];for(const line of part.edges3d)for(let i=1;i<line.length;i++)coords.push(...line[i-1]!,...line[i]!);
      const edges=new THREE.BufferGeometry();edges.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
      scene.add(new THREE.LineSegments(edges,new THREE.LineBasicMaterial({color:clear?0x516963:0x453e34,transparent:true,opacity:clear?.33:.62})));
      for(const mark of part.markings){
        const rings=mark.map(r=>r.map(([x,y])=>new THREE.Vector2(x,y))).sort((a,b)=>Math.abs(THREE.ShapeUtils.area(b))-Math.abs(THREE.ShapeUtils.area(a)));
        if(!rings[0]?.length)continue;
        const shape=new THREE.Shape(rings[0]);shape.holes=rings.slice(1).map(r=>new THREE.Path(r));
        const face=new THREE.ShapeGeometry(shape);face.translate(0,0,mark[0]![0]![2]);
        scene.add(new THREE.Mesh(face,new THREE.MeshBasicMaterial({color:0x24211c,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2})));
      }
    }
    const textures:THREE.Texture[]=[];
    for(const label of annotations){
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
      const font='64px sans-serif';ctx.font=font;
      canvas.width=Math.ceil(ctx.measureText(label.text).width)+8;canvas.height=84;
      ctx.font=font;ctx.fillStyle='#24211c';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(label.text,canvas.width/2,canvas.height/2);
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;textures.push(texture);
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(canvas.width*label.height/48,canvas.height*label.height/48),
        new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
      mesh.position.set(label.x,label.y,label.z+.01);scene.add(mesh);
    }
    scene.add(new THREE.HemisphereLight(0xfffcf4,0xc8cac6,1.8));
    const lamp=new THREE.DirectionalLight(0xffffff,2);lamp.position.set(-1,2,3);scene.add(lamp);
    const center=bounds.getCenter(new THREE.Vector3()),radius=bounds.getSize(new THREE.Vector3()).length();
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,.01,radius*12);
    camera.position.copy(center).addScaledVector(new THREE.Vector3(.5,.38,1.5).normalize(),radius*2);
    const orbit=new OrbitControls(camera,renderer.domElement);orbit.target.copy(center);orbit.update();
    const draw=()=>renderer.render(scene,camera);orbit.addEventListener('change',draw);
    const resize=()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h);
      const ext=bounds.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new THREE.Vector3());const half=.56*Math.max(ext.y,ext.x*h/w);
      camera.top=half;camera.bottom=-half;camera.right=half*w/h;camera.left=-camera.right;camera.updateProjectionMatrix();draw();};
    const observer=new ResizeObserver(resize);observer.observe(host);resize();
    host.dataset.solids=String(parts.length);
    return ()=>{observer.disconnect();orbit.dispose();scene.traverse(obj=>{if(obj instanceof THREE.Mesh||obj instanceof THREE.LineSegments){obj.geometry.dispose();
      for(const material of Array.isArray(obj.material)?obj.material:[obj.material])material.dispose();}});textures.forEach(texture=>texture.dispose());renderer.dispose();renderer.domElement.remove();};
  },[parts,annotations,meshUnits]);
  return <div aria-label="STEP 3D" ref={container} style={{height:'min(54vh, 540px)',width:'100%',overflow:'hidden'}}/>;
}
