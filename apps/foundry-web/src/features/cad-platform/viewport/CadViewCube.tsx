import {Button} from '@blueprintjs/core';
import type {CSSProperties,MouseEvent} from 'react';
import {cadViewportOrientationBasis, type CadViewportOrientation} from './cadViewportOrientation';
import {useCadViewportGizmoDrag,type CadViewportGizmoDrag} from './cadViewportGizmoDrag';
import './CadViewCube.css';

export type CadCubeView='isometric'|'top'|'front'|'right'|'back'|'left'|'bottom';
export type CadViewCubeLabels={top:string;front:string;right:string;home:string;back?:string;left?:string;bottom?:string};
export type CadViewCubeProps={
  view:CadCubeView;
  activeView?:CadCubeView|null;
  onView:(view:CadCubeView)=>void;
  labels:CadViewCubeLabels;
  /** Z-up world vector from the orbit target toward the camera; carries no model geometry. */
  cameraDirection?:readonly[number,number,number];
  /** Complete camera-to-world optical frame, including roll. */
  cameraOrientation?:CadViewportOrientation|null;
  disabled?:boolean;
  className?:string;
  navigation?:{
    drag:CadViewportGizmoDrag;
    labels:{orbit:string;zoom:string;pan:string;projection:string;camera?:string};
    orthographic:boolean;
    panning:boolean;
    zoom:()=>void;
    pan:()=>void;
    toggleProjection:()=>void;
    previewCamera?:()=>void;
    run:(button:HTMLElement,action:()=>void)=>void;
  };
};

const directions:Record<CadCubeView,readonly[number,number,number]>={isometric:[1,-1.35,.95],top:[0,0,1],front:[0,-1,0],right:[1,0,0],back:[0,1,0],left:[-1,0,0],bottom:[0,0,-1]};
const opposite={top:'bottom',bottom:'top',front:'back',back:'front',right:'left',left:'right'} as const;
/** Z-up axis navigation. Every axis end is an actual standard-view command. */
export function CadViewCube({view,activeView,onView,labels,cameraDirection,cameraOrientation,disabled=false,className='',navigation}:CadViewCubeProps){
  const gesture=useCadViewportGizmoDrag(navigation?.drag,disabled);
  const orientation=cadViewportOrientationBasis(cameraOrientation);
  const raw=cameraDirection?.every(Number.isFinite)&&Math.hypot(...cameraDirection)>1e-9?cameraDirection:directions[view];
  const norm=Math.hypot(...raw),direction=orientation?.backward??raw.map(value=>value/norm);
  const xy=Math.hypot(direction[0],direction[1]);
  const right=orientation?.right??(xy>1e-5?[-direction[1]/xy,direction[0]/xy,0]:[1,0,0]);
  const up=orientation?.up??[direction[1]*right[2]-direction[2]*right[1],direction[2]*right[0]-direction[0]*right[2],direction[0]*right[1]-direction[1]*right[0]];
  const active=activeView===undefined?view:activeView;
  const axes=[{name:'right' as const,axis:0,sign:1,label:'X'},{name:'left' as const,axis:0,sign:-1,label:'\u2212X'},
    {name:'back' as const,axis:1,sign:1,label:'Y'},{name:'front' as const,axis:1,sign:-1,label:'\u2212Y'},
    {name:'top' as const,axis:2,sign:1,label:'Z'},{name:'bottom' as const,axis:2,sign:-1,label:'\u2212Z'}].map(axis=>{
      const x=right[axis.axis]*axis.sign*31,y=-up[axis.axis]*axis.sign*31;
      return {...axis,x:Math.abs(x)+Math.abs(y)<1?axis.sign*11:x,y,depth:direction[axis.axis]*axis.sign};
    });
  // Stable ties keep the endpoint table order while distinct depths stay ordered.
  const depthRanks = new Map(
    [...axes].sort((first, second) => first.depth - second.depth)
      .map((axis, index) => [axis.name, index + 1] as const),
  );
  function activate(event:MouseEvent<HTMLElement>,action:()=>void){
    if(gesture.consumeClick(event.currentTarget,event.detail))return;
    if(navigation)navigation.run(event.currentTarget,action);
    else action();
  }
  return <div className={`cad-navigation-cube cad-blender-gizmo${navigation?' cad-navigation-cube--interactive':''}${disabled?' is-disabled':''} ${className}`} data-view={view}>
    {navigation?<div className="cad-navigation-cube__orbit" title={navigation.labels.orbit} aria-hidden="true"
      onPointerDown={event=>gesture.arm('orbit',event)}/>:null}
    <svg viewBox="0 0 100 100" aria-hidden="true">{axes.filter(axis=>axis.sign>0).map(axis=><line key={axis.axis} x1="50" y1="50" x2={50+axis.x} y2={50+axis.y} className={`cad-blender-axis-${axis.axis}`}/>)}</svg>
    {axes.map(axis=><Button key={axis.name} minimal small className={`cad-navigation-cube__face cad-navigation-cube__face--${axis.name} cad-blender-axis-${axis.axis}${axis.sign<0?' is-negative':''}`}
      style={{left:50+axis.x,top:50+axis.y,zIndex:depthRanks.get(axis.name)} as CSSProperties} title={labels[axis.name]??axis.name} aria-label={labels[axis.name]??axis.name} aria-pressed={active===axis.name} active={active===axis.name} disabled={disabled}
      data-behind={navigation && axis.depth < -.08 || undefined} onPointerDown={event=>gesture.arm('orbit',event)}
      onClick={event=>activate(event,()=>onView(navigation && active===axis.name ? opposite[axis.name] : axis.name))}>{axis.label}</Button>)}
    {navigation?<div className="cad-navigation-cube__tools">
      <Button small minimal icon="zoom-in" aria-label={navigation.labels.zoom} title={navigation.labels.zoom} disabled={disabled}
        onPointerDown={event=>gesture.arm('zoom',event)} onClick={event=>activate(event,navigation.zoom)}/>
      <Button small minimal icon="hand" aria-label={navigation.labels.pan} title={navigation.labels.pan} disabled={disabled}
        aria-pressed={navigation.panning} active={navigation.panning} onPointerDown={event=>gesture.arm('pan',event)}
        onClick={event=>activate(event,navigation.pan)}/>
      {navigation.previewCamera?<Button small minimal icon="camera" aria-label={navigation.labels.camera} title={navigation.labels.camera}
        disabled={disabled} onClick={event=>activate(event,navigation.previewCamera!)}/>:null}
      <Button small minimal icon={navigation.orthographic?'grid-view':'cube'} aria-label={navigation.labels.projection} title={navigation.labels.projection}
        aria-pressed={navigation.orthographic} disabled={disabled} onClick={event=>activate(event,navigation.toggleProjection)}/>
    </div>:<Button className="cad-navigation-cube__home" icon="home" minimal small title={labels.home} aria-label={labels.home} aria-pressed={active==='isometric'} disabled={disabled} onClick={()=>onView('isometric')}/>}
  </div>;
}
