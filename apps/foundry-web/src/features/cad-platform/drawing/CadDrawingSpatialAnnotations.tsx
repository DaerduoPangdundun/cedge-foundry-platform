import {useMemo} from 'react';
import type {CadViewportProjectionFrame} from '../viewport/cadViewportContracts';
import type {CadDrawingDocument,CadDrawingPoint} from './cadDrawingDocument';
import {CadDrawingDimensionsSvg} from './CadDrawingDimensionsSvg';
import {CadDrawingRegionSvg} from './CadDrawingRegionSvg';
import {cadDrawingTextLayout,cadDrawingTextPoint} from './cadDrawingText';
import {cadDrawingSpatialProject} from './cadDrawingSpatialProjection';
import type {CadDrawingSpatialSnap} from './CadDrawingCanvas';

type Props={snap?:CadDrawingSpatialSnap|null;document:CadDrawingDocument;frame:CadViewportProjectionFrame;hiddenIds:readonly string[];selectedIds:readonly string[];locale:string};
export function CadDrawingSpatialAnnotations({snap,document,frame,hiddenIds,selectedIds,locale}:Props){
 const visible=useMemo(()=>{
  const layers=new Set(document.layers.filter(layer=>layer.visible).map(layer=>layer.id)),hidden=new Set(hiddenIds);
  return document.entities.filter(entity=>layers.has(entity.layerId)&&!hidden.has(entity.id));
 },[document,hiddenIds]);
 const index=useMemo(()=>new Map(visible.map(entity=>[entity.id,entity])),[visible]);
 const screen=(point:CadDrawingPoint):CadDrawingPoint=>{const projected=cadDrawingSpatialProject(frame,point);if(!projected)throw Error('Annotation lies outside the camera depth range');return projected;};
 const snapPoint=snap?cadDrawingSpatialProject(frame,snap.point):null;
 return <svg data-testid="cad-drawing-spatial-annotations" width="100%" height="100%" viewBox={`0 0 ${frame.width} ${frame.height}`} aria-label={locale.startsWith('zh')?'图纸文字与标注':'Drawing text and dimensions'} style={{position:'absolute',inset:0,pointerEvents:'none',overflow:'hidden'}}>
  {visible.filter(entity=>entity.kind==='region').map(entity=><CadDrawingRegionSvg key={entity.id} entity={entity} screen={screen} zoom={1} spatial selected={selectedIds.includes(entity.id)} locale={locale}/>)}
  {visible.filter(entity=>entity.kind==='text').map(entity=>{
   try{
    const layout=cadDrawingTextLayout(entity),anchor=screen(entity.anchor),up=screen(cadDrawingTextPoint(entity,[0,entity.height]));
    const size=Math.max(1,Math.hypot(up[0]-anchor[0],up[1]-anchor[1]));
    return <g key={entity.id} data-spatial-text-id={entity.id} fill={selectedIds.includes(entity.id)?'#bd741f':'#344251'} fontFamily="sans-serif" fontSize={size}>
     {layout.lines.map((line,lineIndex)=>{
      const at=screen(cadDrawingTextPoint(entity,[layout.offsetX,-layout.offsetY-lineIndex*layout.lineHeight]));
      return <text key={lineIndex} transform={`translate(${at[0]},${at[1]}) scale(${layout.widthFactor},1)`} style={{whiteSpace:'pre'}}>{line||'\u00a0'}</text>;
     })}
    </g>;
   }catch{return null;}
  })}
  <CadDrawingDimensionsSvg document={document} entityIndex={index} screen={screen} zoom={1} locale={locale} spatial/>
  {snapPoint&&snap&&<rect data-testid="cad-drawing-spatial-snap-marker" data-snap-kind={snap.kind} x={snapPoint[0]-4} y={snapPoint[1]-4} width={8} height={8} fill="white" stroke="#1d8b62" strokeWidth={1.5}><title>{snap.kind}</title></rect>}
 </svg>;
}
