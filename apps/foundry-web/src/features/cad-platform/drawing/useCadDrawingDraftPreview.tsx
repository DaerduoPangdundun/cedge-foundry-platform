import { useLayoutEffect } from "react";
import type { CadDraftCircleMode } from "../drafting/cadDraftCircleConstruction";
import type { cadDraftPointInput } from "../drafting/cadDraftPointInput";
import type { CadDraftSnapPath } from "../drafting/cadDraftSnapTargets";
import { CadDrawingEllipseSvg } from "./CadDrawingEllipseSvg";
import { CadDrawingSplineSvg } from "./CadDrawingSplineSvg";
import { cadDrawingArcFromThreePoints, cadDrawingArcPoint } from "./cadDrawingArc";
import { cadDrawingAppendBezierNode, cadDrawingBezierShape } from "./cadDrawingBezier";
import { cadDrawingBezierDraftPoint, cadDrawingBezierDraftShape, type CadDrawingBezierDraftHistory } from "./cadDrawingBezierDraft";
import { cadDrawingBezierPenAppend, cadDrawingBezierPenShape, type CadDrawingBezierPenDraft, type CadDrawingBezierPenGesture } from "./cadDrawingBezierPen";
import type { CadDrawingCanvasProps, CadDrawingShape } from "./cadDrawingCanvasTypes";
import { cadDrawingCircleConstruction } from "./cadDrawingCircleConstruction";
import type { CadDrawingEntity, CadDrawingPoint } from "./cadDrawingDocument";
import { cadDrawingEllipseConstruction } from "./cadDrawingEllipseConstruction";
import { cadDrawingCreateEntity, cadDrawingEntityPath } from "./cadDrawingGeometry";
import { cadDrawingFormatNumber } from "./cadDrawingNumberFormat";
import { cadDrawingRectangleConstruction, type CadDrawingRectangleMode } from "./cadDrawingRectangleConstruction";
import { cadDrawingSketchPreview, type CadDrawingSketchDraft } from "./cadDrawingSketch";
import type { useCadDrawingViewport } from "./useCadDrawingViewport";

type Point = CadDrawingPoint;
type Axis = "x" | "y" | null;
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

type DraftPreviewOptions = {
  props: Pick<CadDrawingCanvasProps,
    "tool" | "document" | "locale" | "onSpatialPreview" | "previewEntities" | "arrayPreview" |
    "pathEditPreview" | "connectPreview" | "subdividePreview" | "dissolvePreview" |
    "chamferPreview" | "filletPreview" | "extendPreview">;
  viewport: Pick<ReturnType<typeof useCadDrawingViewport>, "screen" | "pathData" | "view">;
  zh: boolean;
  previewColor: string;
  draftOwnerMatches: boolean;
  activeCommand: NonNullable<CadDrawingCanvasProps["commandLine"]>["active"];
  points: Point[];
  pointer: Point | null;
  snapMarkerPoint: Point | null;
  snapKind: string;
  origin: Point | undefined;
  text: string;
  axis: Axis;
  pendingShape: CadDrawingShape | null;
  modal: { duplicating?: boolean } | null;
  preview: readonly CadDrawingEntity[] | null;
  sketchDraft: CadDrawingSketchDraft;
  circleMode: CadDraftCircleMode;
  rectangleMode: CadDrawingRectangleMode;
  penMode: boolean;
  penDraft: CadDrawingBezierPenDraft;
  penGesture: CadDrawingBezierPenGesture | null;
  bezierHistory: CadDrawingBezierDraftHistory;
  completeBezier: ReturnType<typeof cadDrawingBezierDraftShape>;
  shapePointInput: (value: string, tool: Parameters<typeof cadDraftPointInput>[1],
    base?: Point, point?: Point | null, constraint?: Axis) => Point | null;
  slotFromInput: (value: string, point: Point | null) => CadDrawingShape | null;
  polygonShape: (point: Point) => CadDrawingShape;
};

export function useCadDrawingDraftPreview({
  props, viewport: { screen, pathData, view }, zh, previewColor, draftOwnerMatches, activeCommand,
  points, pointer, snapMarkerPoint, snapKind, origin, text, axis, pendingShape, modal, preview,
  sketchDraft, circleMode, rectangleMode, penMode, penDraft, penGesture, bezierHistory,
  completeBezier, shapePointInput, slotFromInput, polygonShape
}: DraftPreviewOptions) {
 let ellipsePreview:ReturnType<typeof cadDrawingEllipseConstruction>|null=null;
 let ellipseReference:Point|null=null;
 if(props.tool==='ellipse'){
  try{
   ellipseReference=text.trim()?shapePointInput(text,'line',origin,pointer,axis):pointer;
   if(pendingShape?.kind==='ellipse')ellipsePreview=pendingShape;
   else if(points.length===2){
    if(ellipseReference)ellipsePreview=cadDrawingEllipseConstruction(points[0]!,points[1]!,ellipseReference);
   }
  }catch{/* Retain the axis draft while the width is corrected. */}
 }
 let arcPreview:CadDraftSnapPath|null=null;
 let arcPreviewGeometry:ReturnType<typeof cadDrawingArcFromThreePoints>|null=null;
 let arcEnd:Point|null=null;
 if(props.tool==='arc'&&points.length===2){
  try{
   const end=pendingShape?.kind==='arc'?pendingShape.points[2]
    :text.trim()?shapePointInput(text,'line',origin,pointer,axis):pointer;
   if(end){
    const arc=cadDrawingArcFromThreePoints(points[0]!,points[1]!,end);
    arcPreviewGeometry=arc;
    arcPreview={outline:Array.from({length:65},(_,i)=>cadDrawingArcPoint(arc,i/64)),closed:false};
   }
  }catch{/* Invalid endpoint input stays editable until confirmation. */}
 }
 let sketchPreview:ReturnType<typeof cadDrawingEntityPath>|null=null;
 let sketchSpatialShape:CadDrawingShape|null=null;
 let sketchReference:Point|null=null;
 if(props.tool==='path'){
  try{
   sketchReference=text.trim()?shapePointInput(text,'line',origin,pointer,axis):pointer;
   const shape=pendingShape?.kind==='path'?pendingShape
    :cadDrawingSketchPreview(sketchDraft,sketchReference??sketchDraft.points.at(-1)??[0,0]);
   sketchSpatialShape=shape??null;
   if(shape)sketchPreview=cadDrawingEntityPath({...shape,id:'sketch-preview',layerId:'0',points:shape.points.map(p=>[...p]),bulges:[...shape.bulges]});
  }catch{/* Preserve completed segments while the next input is being corrected. */}
 }
 let slotSpatialShape:CadDrawingShape|null=null; let slotPreview:ReturnType<typeof cadDrawingEntityPath>|null=null;if(props.tool==='slot'&&points.length===2){try{const shape=pendingShape??slotFromInput(text,pointer);slotSpatialShape=shape;if(shape?.kind==='path')slotPreview=cadDrawingEntityPath({...shape,id:'slot-preview',layerId:'0',points:shape.points.map(point=>[...point]),bulges:[...shape.bulges]});}catch{/* Invalid widths remain drafts; Enter reports the precise validation failure. */}}
 let circlePreview:ReturnType<typeof cadDrawingCircleConstruction>|null=null;
 let circleReference:Point|null=null;
 if(props.tool==='circle'){
  try{
   circleReference=text.trim()?shapePointInput(text,'circle',origin,pointer,axis):pointer;
   if(pendingShape?.kind==='circle')circlePreview=cadDrawingCircleConstruction('radius',pendingShape.points);
   else if(points.length===(circleMode==='three-point'?2:1)){
    if(circleReference)circlePreview=cadDrawingCircleConstruction(circleMode,[...points,circleReference]);
   }
  }catch{/* Keep invalid construction points in the editable draft. */}
 }
 let polygonPreview:ReturnType<typeof cadDrawingEntityPath>|null=null;if(props.tool==='polygon'&&points.length===1){try{const reference=text.trim()?shapePointInput(text,'line',points[0],pointer,axis):pointer,shape=pendingShape??(reference?polygonShape(reference):null);if(shape?.kind==='polyline')polygonPreview=cadDrawingEntityPath({kind:'polyline',id:'polygon-preview',layerId:'0',points:shape.points.map(point=>[...point]),closed:shape.closed??false});}catch{/* Keep invalid parameters visible without publishing geometry. */}}
 let bezierPreview:ReturnType<typeof cadDrawingBezierShape>|null=null;
 if(props.tool==='bezier'&&points.length){
  try{
   const reference=text.trim()?shapePointInput(text,'line',origin,pointer,axis):pointer;
   if(text.trim()&&!reference)throw Error('Invalid Bezier point input');
   if(pendingShape?.kind==='spline')bezierPreview=pendingShape;
   else if(penMode){
    bezierPreview=completeBezier;
    if(!penGesture&&!penDraft.closed&&reference)bezierPreview=cadDrawingBezierPenShape(cadDrawingBezierPenAppend(penDraft,reference));
   }else if(bezierHistory.present.extending&&completeBezier){
    bezierPreview=reference?cadDrawingAppendBezierNode({...completeBezier,id:'draft-preview',layerId:'0'},'end',reference):completeBezier;
   }else if(completeBezier){
    bezierPreview=text.trim()&&reference?cadDrawingBezierDraftShape(cadDrawingBezierDraftPoint(bezierHistory,reference).present):completeBezier;
   }else{
    const controls=[...points];
    while(controls.length<4)controls.push(reference??points.at(-1)!);
    bezierPreview=cadDrawingBezierShape(controls);
   }
  }catch{bezierPreview=completeBezier;}
 }

 let drawingPreview:CadDraftSnapPath|null=null;
 if(props.tool==='line'||props.tool==='polyline'||props.tool==='rectangle'||props.tool==='arc'&&points.length<2){
  try{
   if(pendingShape&&(pendingShape.kind==='line'||pendingShape.kind==='polyline'||pendingShape.kind==='rectangle')){
    drawingPreview=cadDrawingEntityPath(cadDrawingCreateEntity(pendingShape,{id:'drawing-preview',layerId:'0'}));
   }else if(points.length){
    const end=text.trim()?shapePointInput(text,props.tool==='arc'?'line':props.tool,origin,pointer,axis):pointer;
    if(end&&(!activeCommand||distance(points.at(-1)!,end)>0)){
     if(props.tool==='rectangle'&&points.length===(rectangleMode==='three-point'?2:1))drawingPreview=cadDrawingEntityPath(cadDrawingCreateEntity(cadDrawingRectangleConstruction(rectangleMode,[...points,end]),{id:'rectangle-preview',layerId:'0'}));
     else drawingPreview={outline:[...points,end],closed:false};
    }else if(activeCommand&&points.length>=2)drawingPreview={outline:points,closed:false};
   }
  }catch{/* Keep invalid input editable without a stale pointer preview. */}
 }
 const previewUnit=props.document.displayUnit??'m',previewFactor=previewUnit==='mm'?1000:previewUnit==='cm'?100:1;
 const previewLength=(value:number)=>`${cadDrawingFormatNumber(value*previewFactor,props.locale)} ${previewUnit}`;
 let draftMeasurement='';
 if(!modal&&circlePreview)draftMeasurement=`${zh?'半径':'Radius'} ${previewLength(circlePreview.radius)} · ${zh?'直径':'Diameter'} ${previewLength(circlePreview.radius*2)}`;
 if(!modal&&arcPreviewGeometry)draftMeasurement=`${zh?'半径':'Radius'} ${previewLength(arcPreviewGeometry.radius)} · ${zh?'弧长':'Arc length'} ${previewLength(arcPreviewGeometry.radius*Math.abs(arcPreviewGeometry.sweepAngle))}`;
 if(!modal&&ellipsePreview)draftMeasurement=`${zh?'半轴 1':'Half-axis 1'} ${previewLength(Math.hypot(...ellipsePreview.frame.xAxis)*ellipsePreview.radius)} · ${zh?'半轴 2':'Half-axis 2'} ${previewLength(Math.hypot(...ellipsePreview.frame.yAxis)*ellipsePreview.radius)}`;
 if(!modal&&drawingPreview&&props.tool==='line'&&drawingPreview.outline.length>=2){
  const [start,end]=drawingPreview.outline.slice(-2),signedAngle=Math.atan2(end![1]-start![1],end![0]-start![0])*180/Math.PI,angle=signedAngle<0?signedAngle+360:signedAngle;
  const displayedAngle=signedAngle<0&&Number(angle.toFixed(4))===360?'359.9999':cadDrawingFormatNumber(angle,props.locale);
  draftMeasurement=`${zh?'长度':'Length'} ${previewLength(distance(start!,end!))} · ${zh?'角度':'Angle'} ${displayedAngle}°`;
 }
 if(!modal&&drawingPreview?.closed&&props.tool==='rectangle'&&drawingPreview.outline.length>=4){
  const [first,second,third]=drawingPreview.outline;
  draftMeasurement=`${zh?'宽':'Width'} ${previewLength(distance(first!,second!))} · ${zh?'高':'Height'} ${previewLength(distance(second!,third!))}`;
 }

 useLayoutEffect(()=>{
  if(!props.onSpatialPreview)return;
  let shape:CadDrawingShape|null=null;
  if(circlePreview)shape=circlePreview.shape;
  else if(ellipsePreview)shape=ellipsePreview;
  else if(arcEnd)shape={kind:'arc',points:[points[0]!,points[1]!,arcEnd]};
  else if(bezierPreview)shape=bezierPreview;
  else if(props.tool==='path')shape=sketchSpatialShape;
  else if(slotSpatialShape)shape=slotSpatialShape;
  else if(drawingPreview&&drawingPreview.outline.length>=2)shape={kind:'polyline',points:drawingPreview.outline,closed:drawingPreview.closed};
  else if(polygonPreview)shape={kind:'polyline',points:polygonPreview.outline,closed:polygonPreview.closed};
  const previewIds=new Set(props.document.entities.map(entity=>entity.id));
  let entities:CadDrawingEntity[]=modal&&preview?preview.map(entity=>{
   if(!modal.duplicating)return entity;
   let id='__drawing-copy-preview-'+entity.id;while(previewIds.has(id))id+='-';
   previewIds.add(id);return {...entity,id};
  }):[];
  if(shape){try{let id='__drawing-preview';while(props.document.entities.some(entity=>entity.id===id))id+='-';entities=[cadDrawingCreateEntity(shape,{id,layerId:props.document.layers.find(layer=>layer.visible)?.id??'0'})];}catch{/* Incomplete drafts keep their accepted construction points. */}}
  for(const entity of entities)previewIds.add(entity.id);
  const operationEntities=[...(props.previewEntities??[]),...(props.arrayPreview??[]),...(props.pathEditPreview??[]),props.connectPreview?.entity,props.subdividePreview,props.dissolvePreview?.entity,props.chamferPreview,props.filletPreview,props.extendPreview];
  for(const entity of operationEntities){
   if(!entity)continue;
   let id='__drawing-operation-preview-'+entity.id;while(previewIds.has(id))id+='-';
   previewIds.add(id);entities.push({...entity,id});
  }
  props.onSpatialPreview(entities,draftMeasurement,snapMarkerPoint&&snapKind?{point:snapMarkerPoint,kind:snapKind}:null);
 });

 return <>
   {draftMeasurement&&<text data-testid="cad-drawing-draft-measurements" style={{userSelect:'none'}} x={16} y={24} fill="var(--cad-draft-dimension-text)" fontSize={12} pointerEvents="none" paintOrder="stroke" stroke="var(--cad-draft-background)" strokeWidth={4} strokeLinejoin="round">{draftMeasurement}</text>}
   {polygonPreview&&<path data-testid="cad-drawing-polygon-preview" d={pathData(polygonPreview)} fill="none" stroke={previewColor} strokeDasharray="5 3" pointerEvents="none"/>}
   {props.tool==='bezier'&&points.length>0&&<path data-testid="cad-drawing-bezier-control-polygon" d={pathData({outline:[...points,...(points.length<4&&pointer?[pointer]:[])],closed:false})} fill="none" stroke="#7d8b98" strokeDasharray="3 4" pointerEvents="none"/>}
   {bezierPreview&&<CadDrawingSplineSvg data-testid="cad-drawing-bezier-preview" entity={{...bezierPreview,id:'bezier-preview',layerId:'0'}} screen={screen} zoom={view.zoom} color={previewColor} strokeWidth={2} preview locale={props.locale}/>}
   {props.tool==='slot'&&points.length>0&&<path data-testid="cad-drawing-slot-centerline" d={`M${screen(points[0]!).join(',')}${(points[1]??pointer)?' L'+screen((points[1]??pointer)!).join(','):''}`} fill="none" stroke="#7d8b98" strokeDasharray="2 4" pointerEvents="none"/>}
   {slotPreview&&<path data-testid="cad-drawing-slot-preview" d={pathData(slotPreview)} fill="none" stroke={previewColor} strokeDasharray="5 3" pointerEvents="none"/>}
   {sketchPreview&&<path data-testid="cad-drawing-sketch-preview" d={pathData(sketchPreview)} fill="none" stroke={previewColor} strokeDasharray="5 3" pointerEvents="none"/>}
   {props.tool==='path'&&sketchDraft.mode==='arc'&&!sketchDraft.through&&sketchDraft.points.length>0&&sketchReference&&<path data-testid="cad-drawing-sketch-leader" d={`M${screen(sketchDraft.points.at(-1)!).join(',')} L${screen(sketchReference).join(',')}`} stroke="#a36b16" fill="none" strokeDasharray="2 4" pointerEvents="none"/>}
   {props.tool==='path'&&sketchDraft.through&&<g pointerEvents="none"><circle data-testid="cad-drawing-sketch-through" cx={screen(sketchDraft.through)[0]} cy={screen(sketchDraft.through)[1]} r={5} fill="white" stroke="#a36b16"/><path d={`M${screen(sketchDraft.points.at(-1)!).join(',')} L${screen(sketchDraft.through).join(',')}${sketchReference?' L'+screen(sketchReference).join(','):''}`} stroke="#a36b16" fill="none" strokeDasharray="2 4"/></g>}
   {props.tool==='ellipse'&&points.length>0&&<path data-testid="cad-drawing-ellipse-axis-guide" d={`M${screen(points[0]!).join(',')}${points[1]?' L'+screen(points[1]).join(',')+' M'+screen(points[0]!).join(','):''}${ellipseReference?' L'+screen(ellipseReference).join(','):''}`} fill="none" stroke="#a36b16" strokeDasharray="2 4" pointerEvents="none"/>}
   {ellipsePreview&&<CadDrawingEllipseSvg data-testid="cad-drawing-ellipse-preview" entity={ellipsePreview} screen={screen} zoom={view.zoom} color={previewColor} preview locale={props.locale}/>}
   {arcPreview&&<path data-testid="cad-drawing-arc-preview" d={pathData(arcPreview)} fill="none" stroke={previewColor} strokeDasharray="5 3"/>}
   {drawingPreview&&<path data-testid="cad-drawing-primitive-preview" d={pathData(drawingPreview)} fill="none" stroke={previewColor} strokeDasharray="5 3"/>}
   {props.tool==='circle'&&points.length>0&&<path data-testid="cad-drawing-circle-construction-guide"
    d={[...points,...(circleReference?[circleReference]:[])].map((point,index)=>`${index?'L':'M'}${screen(point).join(',')}`).join(' ')}
    fill="none" stroke={previewColor} strokeDasharray="3 3" pointerEvents="none"/>}
   {circlePreview&&<circle data-testid="cad-drawing-circle-preview" data-circle-mode={circleMode}
    data-circle-center={circlePreview.center.join(',')} data-circle-radius={circlePreview.radius}
    cx={screen(circlePreview.center)[0]} cy={screen(circlePreview.center)[1]} r={circlePreview.radius*view.zoom}
    fill="none" stroke={previewColor} strokeDasharray="5 3" pointerEvents="none"/>}
   {penMode&&draftOwnerMatches&&penDraft.nodes.map((node,index)=>{
    const active=index===(penGesture?.index??penDraft.nodes.length-1),a=screen(node.anchor),left=screen(node.left),right=screen(node.right);
    return <g key={index} data-pen-node-index={index} pointerEvents="none">
     {active&&<><path data-pen-handle-line d={`M${left.join(',')} L${a.join(',')} L${right.join(',')}`} fill="none" stroke="#a36b16" strokeWidth={1}/><circle data-pen-left-handle cx={left[0]} cy={left[1]} r={3} fill="white" stroke="#a36b16"/><circle data-pen-right-handle cx={right[0]} cy={right[1]} r={3} fill="white" stroke="#a36b16"/></>}
     <rect data-pen-anchor data-pen-close-target={index===0&&penDraft.nodes.length>1||undefined} x={a[0]-3} y={a[1]-3} width={6} height={6} fill={active?'#d97916':'white'} stroke="#a36b16"/>
    </g>;
   })}
   {!penMode&&points.map((p,i)=><circle data-testid="cad-drawing-control-point" data-control-point-index={i} key={i} cx={screen(p)[0]} cy={screen(p)[1]} r={3} fill={previewColor}/>)}
   {snapMarkerPoint&&snapKind&&<rect data-testid="cad-drawing-snap-marker" data-snap-kind={snapKind} x={screen(snapMarkerPoint)[0]-4} y={screen(snapMarkerPoint)[1]-4} width={8} height={8} fill="var(--cad-draft-background)" fillOpacity={.75} stroke="var(--cad-draft-snap)" strokeWidth={1.6} pointerEvents="none"/>}
 </>;
}
