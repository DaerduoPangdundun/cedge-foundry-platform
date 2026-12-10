import {cadAlignedDimensionGeometry,type CadDraftAlignedDimension} from './cadDraftDxfDimensions';
import type {CadPlacedLabel} from './cadDraftLabelLayout';
import {CadDraftLabelLeader} from './CadDraftLabelLeader';
import {CadDraftLabelTarget} from './CadDraftLabelTarget';

export function CadDraftDimensionOverlay({dimensions,screen,layout,targets,onSelectTarget,targetLabel,onInspectTarget,dimensionText}:{dimensions:readonly CadDraftAlignedDimension[];screen:(point:readonly[number,number])=>readonly[number,number];layout?:ReadonlyMap<number,CadPlacedLabel>;targets?:ReadonlyMap<CadDraftAlignedDimension,string>;onSelectTarget?:(id:string,extend:boolean,dimension:CadDraftAlignedDimension)=>void;targetLabel?:(id:string,dimension:CadDraftAlignedDimension)=>string;onInspectTarget?:(id:string,dimension:CadDraftAlignedDimension,active:boolean)=>void;dimensionText?:(dimension:CadDraftAlignedDimension,length:number)=>string}){
  if (!dimensions.length) return null;
  return <g className="cad-draft-dimensions" pointerEvents="none" aria-label="Drawing dimensions">
    {dimensions.map((dimension,index)=>{
      const {a,b,midpoint,height,length}=cadAlignedDimensionGeometry(dimension);
      const placed=layout?.get(index),anchor=screen(midpoint),top=screen([midpoint[0],midpoint[1]+height]);
      const x=placed?placed.box.x+placed.box.width/2:anchor[0],y=placed?placed.box.y+3+placed.fontSize:anchor[1];
      const line=(from:readonly[number,number],to:readonly[number,number],key:string)=>{
        const [x1,y1]=screen(from),[x2,y2]=screen(to);
        return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" vectorEffect="non-scaling-stroke"/>;
      };
      return <g key={index} data-dimension-length={length}>
        {line(dimension.start,a,'start')}{line(dimension.end,b,'end')}{line(a,b,'dimension')}
        <CadDraftLabelLeader label={placed}/>{!placed?.hidden?<CadDraftLabelTarget target={targets?.get(dimension)} onSelect={onSelectTarget?(id,extend)=>onSelectTarget(id,extend,dimension):undefined} label={targetLabel?id=>targetLabel(id,dimension):undefined} onInspect={onInspectTarget?(id,active)=>onInspectTarget(id,dimension,active):undefined}><text data-label-box={placed?JSON.stringify(placed.box):undefined} data-label-overlap={placed?.overlap||undefined} x={x} y={y} textAnchor="middle" fontSize={placed?.fontSize??Math.max(11,Math.hypot(top[0]-anchor[0],top[1]-anchor[1]))} fill="currentColor" stroke={placed?'#f8fafc':undefined} strokeWidth={placed?3:undefined} paintOrder={placed?'stroke':undefined}>{dimensionText?.(dimension,length)??`${Number(length.toPrecision(targets?.has(dimension)?8:12))} m`}</text></CadDraftLabelTarget>:null}
      </g>;
    })}
  </g>;
}
