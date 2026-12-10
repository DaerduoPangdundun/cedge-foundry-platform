import {Button,Popover} from '@blueprintjs/core';
import {useMemo} from 'react';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftCopy,cadDraftError} from './cadDraftCopy';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import {cadDraftWallLoopMetrics} from './cadDraftWallLoopMetrics';

export function CadDraftWallLoopMetricsPopover({points,thickness,locale,coordinatePending=false}:{points:readonly CadSketchPoint[];thickness:number;locale:string;coordinatePending?:boolean}){
 const metrics=useMemo(()=>cadDraftWallLoopMetrics(points,thickness),[points,thickness]),zh=locale.startsWith('zh');
 if(points.length<3)return null;
 const title=zh?'闭合成墙的量测':'Wall quantities if closed';
 const error=!metrics.ok?(metrics.reason==='profile'?cadDraftError(cadDraftCopy(locale),metrics.error):metrics.reason==='thickness'?(zh?'墙厚需为 1mm～100000m。':'Wall thickness must be 1mm–100000m.'):metrics.reason==='wall_length'?(zh?'每段墙轴线需至少 1mm。':'Every wall axis must be at least 1mm long.'):metrics.reason==='capacity'?(zh?'单个闭合墙环最多支持 100 段墙；还需检查场景剩余容量。':'A closed wall loop supports at most100 walls; scene capacity must also be checked.'):(zh?'墙身投影面积未通过校验。':'Wall footprint area could not be verified.')):null;
 const rows=metrics.ok?[
  [zh?'闭合墙轴线总长':'Closed wall axis length',metrics.axisLengthM,'m'],[zh?'中心线围合面积':'Centreline enclosed area',metrics.centreAreaM2,'m²'],[zh?'逐段毛占地合计':'Sum of gross wall footprints',metrics.grossAreaM2,'m²'],[zh?'墙身占地去重':'Wall footprint without overlap',metrics.footprintM2,'m²'],[zh?'墙内净面积':'Clear area inside walls',metrics.clearAreaM2,'m²']
 ] as const:[];
 return <Popover placement="top-start" content={<section className="cad-draft-wall-loop-metrics" aria-label={title} onPointerDown={event=>event.stopPropagation()} onKeyDown={event=>{if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS'))event.stopPropagation();}}><strong>{title}</strong><p>{zh?'仅统计已确认的点，并包含拟添加的闭合边；尚未创建。':'Uses accepted points and the proposed closing edge; nothing has been created.'}</p>{coordinatePending?<p role="status">{zh?'输入框中尚未确认的坐标不计入。':'Unconfirmed coordinates in the input are excluded.'}</p>:null}{metrics.ok?<dl>{rows.map(([label,value,unit])=><div key={label}><dt>{label}</dt><dd>{cadNumericDisplay(value)} {unit}</dd></div>)}</dl>:<p role="alert">{error}</p>}<p>{zh?'按当前墙厚计算有限墙身投影；净面积不代表已生成楼板或专业计量结果。':'Uses finite footprints at the current wall thickness. Clear area does not mean a slab has been created or professional measurement rules applied.'}</p></section>}><Button className="cad-draft-wall-loop-metrics-trigger" small minimal icon="polygon-filter" aria-label={title} title={title} text={zh?'闭合量测':'Closed wall quantities'}/></Popover>;
}
