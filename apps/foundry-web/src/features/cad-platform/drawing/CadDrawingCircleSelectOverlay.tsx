import {forwardRef,memo,useImperativeHandle,useLayoutEffect,useState} from 'react';
import type {CadDrawingPoint} from './cadDrawingDocument';

export type CadDrawingCircleSelectOverlayHandle={moveTo:(point:CadDrawingPoint)=>void};
export type CadDrawingCircleSelectOverlayProps={center:CadDrawingPoint;radius:number;scope:string;originMarks?:string};

/** Transient screen-space cursor only; it owns no drawing or selection state. */
export const CadDrawingCircleSelectOverlay=memo(forwardRef<CadDrawingCircleSelectOverlayHandle,CadDrawingCircleSelectOverlayProps>(function CadDrawingCircleSelectOverlay({center:requested,radius,scope,originMarks},ref){
 const [center,setCenter]=useState<CadDrawingPoint>(()=>[...requested]);
 const moveTo=(point:CadDrawingPoint)=>{if(point.every(Number.isFinite))setCenter(current=>current[0]===point[0]&&current[1]===point[1]?current:[point[0],point[1]]);};
 useImperativeHandle(ref,()=>({moveTo}),[]);
 useLayoutEffect(()=>moveTo(requested),[requested]);
 return <g data-testid="cad-drawing-circle-select" data-circle-select-radius={radius} data-circle-select-scope={scope} pointerEvents="none"><path data-testid="cad-drawing-circle-origins" d={originMarks} fill="none" stroke="#137cbd" strokeWidth={1}/><circle cx={center[0]} cy={center[1]} r={radius} fill="#137cbd" fillOpacity={.04} stroke="#137cbd" strokeWidth={1.5} strokeDasharray="4 3"/></g>;
}));
