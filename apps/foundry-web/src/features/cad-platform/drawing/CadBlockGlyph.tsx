import type {CadSymbolDefinition} from '#shared/cad-symbol-library';

export function CadBlockGlyph({definition:s,turns=0,zoom=1,ports=false}:{
 definition:CadSymbolDefinition;turns?:number;zoom?:number;ports?:boolean;
}){
 return <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round"
  transform={`scale(${zoom} ${-zoom}) rotate(${-90*turns})`}>
  {s.lines.map(([x1,y1,x2,y2],i)=><line key={i} x1={x1} y1={y1} x2={x2} y2={y2} vectorEffect="non-scaling-stroke"/>)}
  {s.circles.map(([cx,cy,r],i)=><circle key={'c'+i} cx={cx} cy={cy} r={r} vectorEffect="non-scaling-stroke"/>)}
  {ports&&Object.entries(s.ports).map(([name,i])=><circle key={'p'+name} cx={s.lines[i]![0]} cy={s.lines[i]![1]} r={2.5/zoom}
   stroke="none" fill="var(--cad-accent,#4f79a6)"><title>{name}</title></circle>)}
 </g>;
}
