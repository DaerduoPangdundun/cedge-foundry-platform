import {Vector3} from 'three';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftLocalPoint,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftTransformMatrix,type CadDraftTransformMode,type CadDraftTransformMotion} from './cadDraftTransform';
import {cadDraftVertexIndices,cadDraftVertexPivot,CadDraftVertexTransformError} from './cadDraftVertexSelection';
import {CadDraftTopologyError} from './cadDraftTopology';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';

export const cadDraftProportionalFalloffs=['smooth','linear','sharp','root','sphere','constant'] as const;
export type CadDraftProportionalFalloff=typeof cadDraftProportionalFalloffs[number];
export type CadDraftProportional={radius:number;falloff:CadDraftProportionalFalloff;connected:boolean};
export type CadDraftProportionalSettings={enabled:boolean;value:string;falloff:CadDraftProportionalFalloff;connected:boolean};
export const cadDraftProportionalDefaults:CadDraftProportionalSettings={enabled:false,value:'1m',falloff:'smooth',connected:false};
export function cadDraftProportionalOptions(settings:CadDraftProportionalSettings):CadDraftProportional|null{
 const radius=cadParseLengthMetres(settings.value);return radius!==null&&radius>=.001&&radius<=100000?{radius,falloff:settings.falloff,connected:settings.connected}:null;
}
export function cadDraftProportionalWeights(points:readonly CadSketchPoint[],indices:readonly number[],options:CadDraftProportional):number[]{
 const count=points.length,selected=cadDraftVertexIndices(indices,count);
 if(count<3||count>256||selected.length!==indices.length||!selected.length||points.some(p=>p.length!==2||!p.every(Number.isFinite))||!Number.isFinite(options.radius)||options.radius<.001||options.radius>100000||!cadDraftProportionalFalloffs.includes(options.falloff))throw new CadDraftTopologyError('proportional_radius');
 const lengths=points.map((p,i)=>Math.hypot(p[0]-points[(i+1)%count]![0],p[1]-points[(i+1)%count]![1]));
 if(lengths.some(length=>!Number.isFinite(length)||length===0))throw new CadDraftTopologyError('edge');
 const connected=Array.from({length:count},(_,index)=>selected.includes(index)?0:Infinity);
 if(options.connected)for(const direction of [1,-1])for(let step=0;step<count*2;step++){const index=direction===1?step%count:(count-1-step%count),next=(index+direction+count)%count;connected[next]=Math.min(connected[next]!,connected[index]!+lengths[direction===1?index:next]!);}
 const distances=points.map((point,index)=>{
  if(selected.includes(index))return 0;
  if(!options.connected)return Math.min(...selected.map(i=>Math.hypot(point[0]-points[i]![0],point[1]-points[i]![1])));
  return connected[index]!;
 });
 return distances.map(distance=>{
  if(distance===0)return 1;if(distance>=options.radius)return 0;
  const t=1-distance/options.radius;
  switch(options.falloff){case 'linear':return t;case 'sharp':return t*t;case 'root':return Math.sqrt(t);case 'sphere':return Math.sqrt(2*t-t*t);case 'constant':return 1;default:return t*t*(3-2*t);}
 });
}

/** Influence is evaluated on the accepted world contour, never the moving preview.
 * Angles/factors are weighted before matrix construction, not chord interpolation. */
export function cadDraftProportionalTransform(component:CadModelComponent,indices:readonly number[],mode:CadDraftTransformMode,motion:CadDraftTransformMotion,options:CadDraftProportional):CadModelComponent{
 cadDraftVertexPivot(component,indices);
 const path=cadDraftPath(component);if(component.kind!=='profile_extrusion'||!path)throw new CadDraftTopologyError('unsupported');
 const weights=cadDraftProportionalWeights(path.outline,indices,options),next=structuredClone(component);
 weights.forEach((weight,index)=>{if(weight===0)return;const source=path.outline[index]!,world=new Vector3(source[0],source[1],0).applyMatrix4(cadDraftTransformMatrix(mode,motion,true,weight)),local=cadDraftLocalPoint(component,[world.x,world.y]);if(!local)throw new CadDraftTopologyError('unsupported');next.points[index]=local;});
 const invalid=cadDraftValidate(next)??cadSketchValidation(cadDraftPath(next)!.outline,true);if(invalid)throw new CadDraftVertexTransformError(invalid,next);
 return next;
}

export function cadDraftProportionalCopy(locale='en-US'){
 const zh=locale.startsWith('zh');return {title:zh?'比例编辑':'Proportional editing',radius:zh?'影响半径':'Influence radius',connected:zh?'沿轮廓距离':'Connected boundary distance',falloff:zh?'衰减':'Falloff',invalid:zh?'影响半径应为 1mm 至 100000m。':'Influence radius must be from 1mm to 100000m.',hint:zh?'O 开关；滚轮 / PageUp、PageDown 调整半径；Shift O 选择衰减。':'O toggles; wheel / PageUp, PageDown adjust radius; Shift O chooses falloff.',labels:zh?['平滑','线性','锐利','根式','球形','恒定']:['Smooth','Linear','Sharp','Root','Sphere','Constant']};
}
export function cadDraftProportionalLabel(options:CadDraftProportional,locale='en-US',mode:CadDraftTransformMode='translate'){
 const copy=cadDraftProportionalCopy(locale);const action=locale.startsWith('zh')?{translate:'移动',rotate:'旋转',scale:'缩放'}[mode]:{translate:'Move',rotate:'Rotate',scale:'Scale'}[mode];return `${action} - ${copy.title} - ${options.radius} m - ${copy.labels[cadDraftProportionalFalloffs.indexOf(options.falloff)]}${options.connected?' - '+copy.connected:''}`;
}
