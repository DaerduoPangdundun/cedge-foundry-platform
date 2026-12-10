import {cadSourceReviewCopy,cadSourceReview} from './cadSourceReview';
import {cadSourceGeometryIssue,cadSourceGeometryIssueLabel} from './cadSourceGeometryIssue';
import {cadSourcePreviewBox,type CadSourceBoxMode} from './cadSourcePreviewBox';
import {Button,Menu,MenuDivider,Popover} from '@blueprintjs/core';
import {useEffect,useRef,useState} from 'react';
import type {CadSourceLine} from './cadModelingContracts';
import {cadSourcePreviewGeometry} from './cadSourcePreviewGeometry';
import {cadSourceEntityRestriction} from './cadSourceEntityRestriction';
import {cadSourcePreviewBounds} from './cadSourcePreviewBounds';
import {cadSourcePreviewHits} from './cadSourcePreviewHits';
import {cadSourceReferenceSegment,type CadSourceCalibrationReference} from './cadSourceScaleCalibration';

export const cadSourceLineHasElevationChange=(line:CadSourceLine)=>Boolean(line.sourceGeometry?.type==='LINE'&&line.sourceGeometry.start[2]!==line.sourceGeometry.end[2]);

export type CadSourceInspection={sequence:number;entityId:string;fingerprint:string};

/** A view of exact source XYZ, never a metre conversion or a reconstructed wall. */
export function CadSourceLinePreview({lines,selected,disabled,onToggle,onBoxSelect,locale='en-US',calibrationReference,inspection,onClearInspection}:{lines:readonly CadSourceLine[];selected:ReadonlySet<string>;disabled:boolean;onToggle:(id:string,checked:boolean)=>void;onBoxSelect?:(ids:readonly string[],mode:CadSourceBoxMode)=>void;locale?:string;calibrationReference?:CadSourceCalibrationReference;inspection?:CadSourceInspection;onClearInspection?:()=>void}){
 const zh=locale.startsWith('zh'),copy=zh?{title:'原图平面选线',hint:'仅显示当前已读取和筛选的直线，坐标保留原图单位。橙色虚线的两端标高不同，不能用作当前竖直墙轴线。',all:'适配已读直线',selected:'适配已选直线',in:'放大',out:'缩小',missing:'部分直线没有预览坐标，仍可通过下方列表选择。',spatial:'两端标高不同',pan:'中键拖动平移'}:{title:'Source line plan preview',hint:'Only loaded, filtered lines are shown, in original source units. Orange dashed lines have different endpoint elevations and cannot define these vertical wall axes.',all:'Fit loaded lines',selected:'Fit selected lines',in:'Zoom in',out:'Zoom out',missing:'Some lines have no preview coordinates; use the list below to select them.',spatial:'Different endpoint elevations',pan:'Drag with the middle mouse button to pan'};
 const profiles=lines.some(line=>line.entityType==='LWPOLYLINE');
 if(lines.some(line=>line.entityType==='CIRCLE'))Object.assign(copy,zh?{title:'原图圆形选取',hint:'显示已读取的水平原始圆形，保留原图单位和精确圆心、半径。点击圆周或按回车、空格选择。',all:'适配已读圆形',selected:'适配已选圆形',missing:'部分圆形无法提供可靠平面预览，请查看列表中的限制原因。'}:{title:'Source circle plan preview',hint:'Loaded original horizontal circles in source units, preserving exact centers and radii. Click a circumference or press Enter or Space to select.',all:'Fit loaded circles',selected:'Fit selected circles',missing:'Some circles cannot provide a reliable plan preview; see the restrictions in the list.'});
 if(profiles)Object.assign(copy,zh?{title:'原图轮廓选取',hint:'显示已读取和筛选的水平直边轮廓，保留原图单位和朝向。点击边界或用回车、空格选择；橙色虚线表示当前不支持建模的边界。',all:'适配已读轮廓',selected:'适配已选轮廓',missing:'部分对象无法提供可靠平面预览，请查看列表中的限制原因。'}:{title:'Source outline plan preview',hint:'Loaded, filtered horizontal straight-edged outlines in original source units and orientation. Click an edge or press Enter or Space to select. Orange dashed boundaries cannot be modeled.',all:'Fit loaded outlines',selected:'Fit selected outlines',missing:'Some objects cannot provide a reliable plan preview; see the restrictions in the list.'});
 const geometry=lines.flatMap(line=>{const plan=cadSourceReview(line,locale).previewAvailable?cadSourcePreviewGeometry(line):undefined;return plan?[{line,...plan}]:[];});
 const [fitSelected,setFitSelected]=useState(false),[zoom,setZoom]=useState(1),[pan,setPan]=useState<[number,number]>([0,0]);
 type Picker={lines:readonly CadSourceLine[];hits:CadSourceLine[];x:number;y:number};
 const [picker,setPickerState]=useState<Picker|null>(null),pickerRef=useRef<Picker|null>(null);
 const setPicker=(value:Picker|null)=>{pickerRef.current=value;setPickerState(value);};
 const [boxArmed,setBoxArmed]=useState(false),[box,setBox]=useState<{id:number;button:number;start:[number,number];end:[number,number];mode:CadSourceBoxMode;lines:readonly CadSourceLine[]}|null>(null),boxRef=useRef<typeof box>(null),suppressClick=useRef(false);
 const changeBox=(value:typeof box)=>{boxRef.current=value;setBox(value);};
 const section=useRef<HTMLElement>(null),svg=useRef<SVGSVGElement>(null),group=useRef<SVGGElement>(null),menu=useRef<HTMLDivElement>(null),alive=useRef(true);
 const latest=useRef({lines,selected,disabled,onToggle,inspection});latest.current={lines,selected,disabled,onToggle,inspection};
 useEffect(()=>{pickerRef.current=null;setPickerState(null);boxRef.current=null;setBox(null);setBoxArmed(false);},[lines,disabled]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;pickerRef.current=null;};},[]);
 const drag=useRef<{id:number;x:number;y:number;pan:[number,number];scale:number}>();
 useEffect(()=>{
  if(!inspection||!lines.some(line=>line.entityId===inspection.entityId&&line.fingerprint===inspection.fingerprint&&cadSourcePreviewGeometry(line)))return;
  const requested=inspection;setFitSelected(false);setZoom(1);setPan([0,0]);setPicker(null);changeBox(null);setBoxArmed(false);drag.current=undefined;
  const frame=requestAnimationFrame(()=>{if(alive.current&&!latest.current.disabled&&latest.current.inspection===requested&&latest.current.lines.some(line=>line.entityId===requested.entityId&&line.fingerprint===requested.fingerprint))svg.current?.focus();});return()=>cancelAnimationFrame(frame);
 },[inspection?.sequence,inspection?.entityId,inspection?.fingerprint]);
 if(!geometry.length)return null;
 const inspected=inspection?geometry.find(item=>item.line.entityId===inspection.entityId&&item.line.fingerprint===inspection.fingerprint):undefined;
 const selectedLines=geometry.filter(item=>selected.has(item.line.entityId)),fit=inspected?[inspected]:fitSelected&&selectedLines.length?selectedLines:geometry;
 const bounds=cadSourcePreviewBounds(fit.map(item=>item.points));if(!bounds)return null;
 const {minX,minY,maxX,maxY}=bounds;
 const minimum=Number.EPSILON*Math.max(1,Math.abs(minX),Math.abs(minY));
 const span=Math.max(maxX-minX,maxY-minY,minimum),scale=Math.min(560/Math.max(maxX-minX,minimum),220/Math.max(maxY-minY,minimum));
 if(!Number.isFinite(scale)||!Number.isFinite(span))return null;
 // Subtract the source origin before scaling, so large CAD coordinates remain usable.
 const project=(point:readonly number[])=>[300+(point[0]!-minX-(maxX-minX)/2)*scale,130-(point[1]!-minY-(maxY-minY)/2)*scale];
 const reset=(selected:boolean)=>{onClearInspection?.();setPicker(null);setFitSelected(selected);setZoom(1);setPan([0,0]);};
 const screenMatrix=()=>group.current?.getScreenCTM?.();
 function sourcePoint(clientX:number,clientY:number):[number,number]|undefined{
  const matrix=screenMatrix(),rect=section.current?.getBoundingClientRect();if(!matrix||!rect)return;
  const determinant=matrix.a*matrix.d-matrix.b*matrix.c,pixelScale=Math.hypot(matrix.a,matrix.b);
  if(!Number.isFinite(determinant)||!determinant||!(pixelScale>0))return;
  const x=clientX-matrix.e,y=clientY-matrix.f,localX=(matrix.d*x-matrix.c*y)/determinant,localY=(-matrix.b*x+matrix.a*y)/determinant;
  const source:[number,number]=[minX+(maxX-minX)/2+(localX-300)/scale,minY+(maxY-minY)/2-(localY-130)/scale];
  return source;
 }
 function openPicker(clientX:number,clientY:number){
  if(disabled)return;const source=sourcePoint(clientX,clientY),rect=section.current?.getBoundingClientRect(),matrix=screenMatrix();if(!source||!rect||!matrix)return;const pixelScale=Math.hypot(matrix.a,matrix.b);
  const hits=cadSourcePreviewHits(geometry,source,7/(pixelScale*scale));
  if(!hits.length){setPicker(null);return;}
  setPicker({lines,hits,x:clientX-rect.left,y:clientY-rect.top});
 }
 function choose(owner:Picker,line:CadSourceLine){
  const current=latest.current;if(!alive.current||pickerRef.current!==owner||current.disabled||current.lines!==owner.lines)return;
  const match=current.lines.find(row=>row.entityId===line.entityId&&row.handle===line.handle&&row.fingerprint===line.fingerprint);
  if(!match)return;
  const checked=current.selected.has(line.entityId);if(!checked&&(cadSourceEntityRestriction(match,locale)||current.selected.size>=100))return;
  setPicker(null);current.onToggle(line.entityId,!checked);svg.current?.focus();
 }
 const currentPicker=picker?.lines===lines&&!disabled?picker:null;
 const focusMenu=()=>{const first=menu.current?.querySelector<HTMLButtonElement>('button[role="menuitemcheckbox"]:not(:disabled)');(first??menu.current)?.focus();};
 return <section ref={section} data-source-inspection={inspected?.line.handle} className="cad-source-line-preview" aria-label={copy.title} onKeyDownCapture={event=>{if(event.key==='Escape'&&(boxArmed||boxRef.current)){event.preventDefault();event.stopPropagation();suppressClick.current=boxRef.current?.button===0;changeBox(null);setBoxArmed(false);svg.current?.focus();return;}if(onBoxSelect&&!disabled&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key.toLowerCase()==='b'){event.preventDefault();event.stopPropagation();setPicker(null);setBoxArmed(true);svg.current?.focus();return;}if(event.key==='Escape'&&pickerRef.current){event.preventDefault();event.stopPropagation();setPicker(null);svg.current?.focus();}}}>
  <div className="cad-source-preview-controls"><strong>{copy.title}</strong>
   {onBoxSelect?<Button small minimal icon="selection" active={boxArmed} aria-pressed={boxArmed} text={zh?'框选 (B)':'Box select (B)'} disabled={disabled} onClick={()=>{changeBox(null);setPicker(null);setBoxArmed(value=>!value);svg.current?.focus();}}/>:null}
   <Button small minimal icon="zoom-in" aria-label={copy.in} disabled={zoom>=32} onClick={()=>{setPicker(null);setZoom(value=>Math.min(32,value*1.5));}}/>
   <Button small minimal icon="zoom-out" aria-label={copy.out} disabled={zoom<=.1} onClick={()=>{setPicker(null);setZoom(value=>Math.max(.1,value/1.5));}}/>
   <Button small minimal icon="zoom-to-fit" text={copy.all} onClick={()=>reset(false)}/>
   <Button small minimal icon="locate" text={copy.selected} disabled={!selectedLines.length} onClick={()=>reset(true)}/>
  </div>
  <svg ref={svg} tabIndex={0} className="cad-source-preview-canvas" viewBox="0 0 600 260" role="group" aria-label={copy.title} data-zoom={zoom} style={{cursor:boxArmed?'crosshair':undefined}} onContextMenu={event=>{event.preventDefault();if(boxArmed||boxRef.current){event.stopPropagation();suppressClick.current=boxRef.current?.button===0;changeBox(null);setBoxArmed(false);}}}
   onClickCapture={event=>{if(suppressClick.current&&event.button===0){suppressClick.current=false;event.preventDefault();event.stopPropagation();return;}if(event.button===0&&event.altKey){event.preventDefault();event.stopPropagation();openPicker(event.clientX,event.clientY);}else if(pickerRef.current)setPicker(null);}}
   onPointerDown={event=>{if(boxArmed&&onBoxSelect&&!disabled&&(event.button===0||event.button===1)){const point=sourcePoint(event.clientX,event.clientY);if(!point)return;event.preventDefault();event.stopPropagation();setPicker(null);changeBox({id:event.pointerId,button:event.button,start:point,end:point,mode:event.button===1||event.ctrlKey||event.shiftKey?'subtract':'add',lines});event.currentTarget.setPointerCapture?.(event.pointerId);return;}if(event.button!==1)return;setPicker(null);event.preventDefault();const rect=event.currentTarget.getBoundingClientRect();drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,pan:[...pan],scale:Math.max(600/Math.max(1,rect.width),260/Math.max(1,rect.height))};event.currentTarget.setPointerCapture?.(event.pointerId);}}
   onPointerMove={event=>{const selecting=boxRef.current;if(selecting?.id===event.pointerId){const point=sourcePoint(event.clientX,event.clientY);if(point)changeBox({...selecting,end:point});return;}const active=drag.current;if(active?.id===event.pointerId)setPan([active.pan[0]+(event.clientX-active.x)*active.scale,active.pan[1]+(event.clientY-active.y)*active.scale]);}}
   onPointerUp={event=>{const selecting=boxRef.current;if(selecting?.id===event.pointerId){event.preventDefault();event.stopPropagation();suppressClick.current=selecting.button===0;changeBox(null);setBoxArmed(false);event.currentTarget.releasePointerCapture?.(event.pointerId);if(!disabled&&alive.current&&selecting.lines===lines)onBoxSelect?.(cadSourcePreviewBox(lines,selecting.start,sourcePoint(event.clientX,event.clientY)??selecting.end),selecting.mode);svg.current?.focus();return;}if(drag.current?.id===event.pointerId){drag.current=undefined;event.currentTarget.releasePointerCapture?.(event.pointerId);}}}
   onPointerCancel={()=>{drag.current=undefined;changeBox(null);setBoxArmed(false);suppressClick.current=false;}}>
   <title>{`${copy.title} · ${copy.pan}`}</title>
   <g ref={group} transform={`translate(${300+pan[0]} ${130+pan[1]}) scale(${zoom}) translate(-300 -130)`}>
    {inspected?(()=>{const box=cadSourcePreviewBounds([inspected.points]);if(!box)return null;const a=project([box.minX,box.maxY]),b=project([box.maxX,box.minY]);return <rect data-source-inspection-frame x={a[0]-6} y={a[1]-6} width={b[0]-a[0]+12} height={b[1]-a[1]+12} fill="none" stroke="#88704b" strokeDasharray="4 4" strokeWidth="1.5" pointerEvents="none" vectorEffect="non-scaling-stroke"/>;})():null}
    {geometry.filter(item=>item.points.every(p=>project(p).every(Number.isFinite))).map(({line,points,closed,circle})=>{const path=points.map((point,index)=>`${index?'L':'M'}${project(point).join(' ')}`).join(' ')+(closed?' Z':''),checked=selected.has(line.entityId),spatial=cadSourceLineHasElevationChange(line),restriction=cadSourceEntityRestriction(line,locale),issue=cadSourceGeometryIssue(line),locked=disabled||!checked&&(Boolean(restriction)||selected.size>=100);
     const center=circle?project(circle.center):undefined;
     const toggle=()=>{if(!locked)onToggle(line.entityId,!checked);};
     return <g key={line.entityId} role="checkbox" aria-label={`${line.handle} / ${line.layer||'0'}`} aria-checked={checked} aria-disabled={locked} tabIndex={locked?-1:0} data-source-line={line.handle} data-spatial-line={spatial||undefined} className={checked?'is-selected':undefined}
      onClick={event=>{if(event.button===0)toggle();}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();if(event.altKey){const matrix=screenMatrix(),point=circle?[circle.center[0]+circle.radius,circle.center[1]]:points[0];if(matrix&&point){const p=project(point);openPicker(matrix.a*p[0]+matrix.c*p[1]+matrix.e,matrix.b*p[0]+matrix.d*p[1]+matrix.f);}}else toggle();}}}>
      <title>{`${line.handle} / ${line.layer||'0'}${restriction?' · '+restriction:''}`}</title>
      {circle&&center?<>
       <circle cx={center[0]} cy={center[1]} r={circle.radius*scale} fill="none" stroke="transparent" strokeWidth="14" vectorEffect="non-scaling-stroke"/>
       <circle className="cad-source-preview-line" cx={center[0]} cy={center[1]} r={circle.radius*scale} fill="none" stroke={checked?'#176ac5':'#596b7b'} strokeWidth={checked?3:1.5} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
      </>:<>
       <path d={path} fill="none" stroke="transparent" strokeWidth="14" vectorEffect="non-scaling-stroke"/>
       <path className="cad-source-preview-line" d={path} fill="none" stroke={checked?'#176ac5':restriction?'#b76824':'#596b7b'} strokeWidth={checked?3:1.5} strokeDasharray={restriction?'5 4':undefined} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
      </>}
      {issue?<g data-source-profile-problem={line.handle} data-source-problem-kind={issue.kind} role="img" aria-label={cadSourceGeometryIssueLabel(issue,locale)} pointerEvents="none" stroke="#c73737" fill="#fff">
       {issue.edges.map(index=>{const a=points[index],b=points[(index+1)%points.length];if(!a||!b)return null;const p=project(a),q=project(b);return <line key={index} data-source-problem-edge={index} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} strokeWidth="3.5" vectorEffect="non-scaling-stroke"/>;})}
       {issue.vertices.map(index=>{const point=points[index];if(!point)return null;const p=project(point);return <circle key={index} data-source-problem-vertex={index} cx={p[0]} cy={p[1]} r="4" strokeWidth="2" vectorEffect="non-scaling-stroke"/>;})}
      </g>:null}
     </g>;
    })}
    {(()=>{const reference=calibrationReference,line=reference&&lines.find(line=>line.entityId===reference.entityId&&line.fingerprint===reference.fingerprint&&selected.has(line.entityId)),segment=line&&cadSourceReferenceSegment(line,reference!.measureKey);if(!segment)return null;const [a,b]=segment.map(project);return <g data-calibration-reference={line!.handle} data-reference-measure={reference!.measureKey} pointerEvents="none" stroke="#993c89" fill="#993c89"><line x1={a![0]} y1={a![1]} x2={b![0]} y2={b![1]} strokeWidth="4" strokeDasharray="7 3" vectorEffect="non-scaling-stroke"/><circle cx={a![0]} cy={a![1]} r="4"/><circle cx={b![0]} cy={b![1]} r="4"/><text x={(a![0]!+b![0]!)/2} y={(a![1]!+b![1]!)/2-9} stroke="none" textAnchor="middle" fontSize="12">{`${zh?'校准参照':'Calibration reference'} · ${line!.handle}`}</text></g>;})()}
    {box&&box.lines===lines?<rect data-source-selection-box x={Math.min(project(box.start)[0],project(box.end)[0])} y={Math.min(project(box.start)[1],project(box.end)[1])} width={Math.abs(project(box.start)[0]-project(box.end)[0])} height={Math.abs(project(box.start)[1]-project(box.end)[1])} fill="#176ac5" fillOpacity={.12} stroke="#176ac5" strokeDasharray="5 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>:null}
   </g>
  </svg>
  {inspected?<p role="status" className="cad-source-inspection-status">{cadSourceReviewCopy(locale).current}: {inspected.line.handle} / {inspected.line.layer||'0'} - {cadSourceReviewCopy(locale).notSelection} <Button small minimal text={cadSourceReviewCopy(locale).clear} onClick={()=>reset(false)}/></p>:null}
  {geometry.some(item=>cadSourceGeometryIssue(item.line))?<p role="status" className="cad-source-profile-diagnostic-note">{zh?'红色标记为当前预览的源轮廓问题边或点；已禁止建模选择，原图保持不变。':'Red marks identify problematic source edges or vertices in this preview. Modeling selection is blocked; source geometry is unchanged.'}</p>:null}
  <p>{copy.hint}</p>{onBoxSelect?<p>{zh?'B 追加框选完整对象；Shift/中键移除（Ctrl 也可），Esc/右键取消。只选择当前已读取、筛选且支持建模的对象。':'B adds complete boxed objects; Shift/MMB subtracts (Ctrl also works), Esc/RMB cancels. Only loaded, filtered, supported objects are selected.'}</p>:null}<p>{zh?'重叠对象：Alt+点击，或聚焦后 Alt+Enter，按句柄选择。':'Overlapping objects: Alt+click, or focus and press Alt+Enter, then choose a handle.'}</p>{geometry.length<lines.length?<p>{copy.missing}</p>:null}
  {currentPicker?<span style={{position:'absolute',left:currentPicker.x,top:currentPicker.y,pointerEvents:'none'}}><Popover isOpen placement="bottom-start" inheritDarkTheme={false} popoverClassName="cad-source-overlap-popover" onInteraction={open=>{if(!open)setPicker(null);}} onOpened={focusMenu} content={
   <div ref={menu} tabIndex={-1} onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setPicker(null);svg.current?.focus();return;}
    const items=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitemcheckbox"]:not(:disabled)')],index=items.indexOf(document.activeElement as HTMLButtonElement);
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)&&items.length){event.preventDefault();event.stopPropagation();items[event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:index<0?items.length-1:(index-1+items.length)%items.length]?.focus();}
   }}><Menu aria-label={zh?'选择重叠原图对象':'Choose overlapping source object'}><MenuDivider title={`${zh?'选择原图对象':'Choose source object'} (${currentPicker.hits.length})`}/>{currentPicker.hits.map(line=>{
    const checked=selected.has(line.entityId),reason=cadSourceEntityRestriction(line,locale),locked=disabled||!checked&&(Boolean(reason)||selected.size>=100);
    return <li key={line.entityId} role="none"><Button minimal fill alignText="left" role="menuitemcheckbox" aria-checked={checked} data-source-candidate={line.handle} disabled={locked} icon={checked?'tick':'blank'} title={reason} text={`${line.handle} / ${line.layer||'0'}`} onClick={()=>choose(currentPicker,line)}/></li>;
   })}</Menu></div>
  }><span style={{display:'block',width:1,height:1}}/></Popover></span>:null}
 </section>;
}
