import type {CadDraftAnnotation} from './cadDraftAnnotations';
import type {CadPlacedLabel} from './cadDraftLabelLayout';
import {CadDraftLabelLeader} from './CadDraftLabelLeader';
import {CadDraftLabelTarget} from './CadDraftLabelTarget';
export function CadDraftAnnotationOverlay({annotations,screen,layout,targets,onSelectTarget,targetLabel}:{annotations:readonly CadDraftAnnotation[];screen:(point:readonly[number,number])=>readonly[number,number];layout?:ReadonlyMap<string,CadPlacedLabel>;targets?:ReadonlyMap<CadDraftAnnotation,string>;onSelectTarget?:(id:string,extend:boolean)=>void;targetLabel?:(id:string)=>string}){
  return <g className="cad-draft-annotations" pointerEvents="none" aria-label="Drawing annotations">
    {annotations.map(note=>{
      const placed=layout?.get(note.id);if(placed?.hidden)return null;
      const anchor=screen(note.position),top=screen([note.position[0],note.position[1]+note.height]),x=placed?placed.box.x+3:anchor[0],y=placed?placed.box.y+3+placed.fontSize:anchor[1];
      const authoredHeight=Math.hypot(top[0]-anchor[0],top[1]-anchor[1]);
      const height=placed?.fontSize??(note.layer==='CEDGE_QUANTITY_LABEL'&&note.id.startsWith('cad-auto-')?Math.max(12,authoredHeight):authoredHeight);
      return <CadDraftLabelTarget key={note.id} target={targets?.get(note)} onSelect={onSelectTarget} label={targetLabel}><CadDraftLabelLeader label={placed}/><text data-annotation-id={note.id} data-label-box={placed?JSON.stringify(placed.box):undefined} data-label-overlap={placed?.overlap||undefined} x={x} y={y} fontSize={height} fill="currentColor" stroke={placed?'#f8fafc':undefined} strokeWidth={placed?3:undefined} paintOrder={placed?'stroke':undefined} strokeLinejoin="round" transform={`rotate(${-note.rotationDegrees} ${x} ${y})`}>
        <title>{note.text}</title>{(placed?.lines??note.text.split(/\r?\n/u)).map((line,index)=><tspan key={index} x={x} dy={index===0?0:height*1.2}>{line}</tspan>)}
      </text></CadDraftLabelTarget>;
    })}
  </g>;
}
