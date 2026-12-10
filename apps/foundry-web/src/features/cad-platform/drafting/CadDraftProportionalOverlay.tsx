import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftPath} from './cadDraftGeometry';
import {cadDraftProportionalCopy,cadDraftProportionalWeights,cadDraftProportionalOptions,type CadDraftProportionalSettings} from './cadDraftProportional';
export function CadDraftProportionalOverlay({source,candidate,indices,activeIndex,settings,locale,screen,zoom,height}:{source:CadModelComponent;candidate:CadModelComponent|null;indices:readonly number[];activeIndex:number;settings:CadDraftProportionalSettings;locale:string;screen:(point:CadSketchPoint)=>CadSketchPoint;zoom:number;height:number}){
 const options=cadDraftProportionalOptions(settings),path=cadDraftPath(source);if(!options||!path)return null;
 let weights:number[];try{weights=cadDraftProportionalWeights(path.outline,indices,options);}catch{return null;}
 const drawn=candidate?cadDraftPath(candidate):path,origin=path.outline[activeIndex];if(!drawn||!origin)return null;
 const point=screen(origin),copy=cadDraftProportionalCopy(locale),before=cadDraftQuantities(source),after=candidate?cadDraftQuantities(candidate):undefined,affected=weights.filter((weight,index)=>weight>0&&!indices.includes(index)).length;
 const label=`${copy.title} · ${copy.radius}: ${options.radius} m · ${copy.labels[['smooth','linear','sharp','root','sphere','constant'].indexOf(options.falloff)]} · +${affected}${before.ok&&after?.ok?` · ${Number(before.areaM2.toPrecision(7))} → ${Number(after.areaM2.toPrecision(7))} m²`:''}`;
 return <g data-proportional-preview data-proportional-radius={options.radius} data-proportional-affected={affected} pointerEvents="none" role="img" aria-label={label}>
  <circle data-proportional-radius-ring cx={point[0]} cy={point[1]} r={options.radius*zoom} fill="none" stroke="#5785af" strokeWidth="1.3" strokeDasharray="5 4"><title>{copy.radius}</title></circle>
  {weights.map((weight,index)=>weight>0&&!indices.includes(index)?<circle key={index} data-proportional-index={index} data-proportional-weight={weight} cx={screen(drawn.outline[index]!)[0]} cy={screen(drawn.outline[index]!)[1]} r="5" fill="#5d8db7" fillOpacity={.25+.75*weight} stroke="#335d80"/>:null)}
  <text data-proportional-readout x="12" y={height-36} fontSize="12" fill="#335d80">{label}</text>
 </g>;
}
