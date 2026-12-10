import {Vector3} from 'three';
import type {CadWall} from '../modeling/cadModelingContracts';
import {cadTransformMatrix} from '../modeling/cadObjectTransform';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadWallFootprintUnionArea} from '../modeling/cadWallFootprintArea';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftWallEndpointAtParameter,CadDraftWallBoundaryError} from './cadDraftWallBoundary';
export type CadWallCornerEndpoint='start'|'end';
type Reason='unsupported'|'elevation'|'parallel'|'overlap'|'distance'|'limit'|'openings'|'geometry';
export class CadDraftWallCornerError extends Error{constructor(readonly reason:Reason,readonly movements?:readonly[number,number]){super(reason);}}
type Axis={points:[CadSketchPoint,CadSketchPoint];delta:CadSketchPoint;length:number;z:number[]};
function axis(wall:CadWall):Axis{
 if(wall.kind!=='wall'||cadDraftValidate(wall))throw new CadDraftWallCornerError('unsupported');
 const points=cadDraftPath(wall)?.outline;if(!points||points.length!==2||cadSketchValidation(points,false))throw new CadDraftWallCornerError('unsupported');
 const matrix=cadTransformMatrix(wall.transform),z=([wall.start,wall.end]).map(p=>new Vector3(p[0],p[1],wall.base).applyMatrix4(matrix).z);
 if(!z.every(Number.isFinite)||Math.abs(z[0]!-z[1]!)>1e-8)throw new CadDraftWallCornerError('elevation');
 const delta:CadSketchPoint=[points[1]![0]-points[0]![0],points[1]![1]-points[0]![1]];return {points:points as [CadSketchPoint,CadSketchPoint],delta,length:Math.hypot(...delta),z};
}
function geometry(first:CadWall,second:CadWall){
 if(first.id===second.id)throw new CadDraftWallCornerError('unsupported');
 const a=axis(first),b=axis(second);if(Math.max(...a.z,...b.z)-Math.min(...a.z,...b.z)>1e-8)throw new CadDraftWallCornerError('elevation');
 const delta:CadSketchPoint=[b.points[0][0]-a.points[0][0],b.points[0][1]-a.points[0][1]],det=a.delta[0]*b.delta[1]-a.delta[1]*b.delta[0],epsilon=Number.EPSILON*64*Math.max(1,a.length,b.length,...a.points.flat().map(Math.abs),...b.points.flat().map(Math.abs));
 const parameter=(p:CadSketchPoint,line:Axis)=>((p[0]-line.points[0][0])*line.delta[0]+(p[1]-line.points[0][1])*line.delta[1])/(line.length*line.length);
 if(Math.abs(det)>Number.EPSILON*64*a.length*b.length){const ta=(delta[0]*b.delta[1]-delta[1]*b.delta[0])/det,tb=(delta[0]*a.delta[1]-delta[1]*a.delta[0])/det;return {a,b,epsilon,parameter,kind:'intersection' as const,ta,tb};}
 const gap=Math.abs(delta[0]*a.delta[1]-delta[1]*a.delta[0])/a.length;if(gap>epsilon)throw new CadDraftWallCornerError('parallel');
 const ends=b.points.map(p=>parameter(p,a)),overlap=(Math.min(1,Math.max(...ends))-Math.max(0,Math.min(...ends)))*a.length;if(overlap>epsilon)throw new CadDraftWallCornerError('overlap');
 return {a,b,epsilon,parameter,kind:'collinear' as const,ta:0,tb:0};
}
export function cadDraftWallCornerDefaults(first:CadWall,second:CadWall):[CadWallCornerEndpoint,CadWallCornerEndpoint]{
 try{const g=geometry(first,second);if(g.kind==='intersection')return [g.ta<.5?'start':'end',g.tb<.5?'start':'end'];let best=Infinity,pair:[CadWallCornerEndpoint,CadWallCornerEndpoint]=['end','start'];for(const a of ['start','end'] as const)for(const b of ['start','end'] as const){const x=g.a.points[a==='start'?0:1],y=g.b.points[b==='start'?0:1],distance=Math.hypot(x[0]-y[0],x[1]-y[1]);if(distance<best){best=distance;pair=[a,b];}}return pair;}catch{return ['end','start'];}
}
export function cadDraftWallCorner(first:CadWall,second:CadWall,endpoints:readonly[CadWallCornerEndpoint,CadWallCornerEndpoint],maximum:number){
 if(!Number.isFinite(maximum)||maximum<=0||maximum>100000)throw new CadDraftWallCornerError('distance');
 if(!endpoints.every(endpoint=>endpoint==='start'||endpoint==='end'))throw new CadDraftWallCornerError('geometry');
 const g=geometry(first,second),old=[g.a.points[endpoints[0]==='start'?0:1],g.b.points[endpoints[1]==='start'?0:1]] as const;
 const joint:CadSketchPoint=g.kind==='intersection'?[g.a.points[0][0]+g.ta*g.a.delta[0],g.a.points[0][1]+g.ta*g.a.delta[1]]:[old[0][0]/2+old[1][0]/2,old[0][1]/2+old[1][1]/2];
 const ta=g.kind==='intersection'?g.ta:g.parameter(joint,g.a),tb=g.kind==='intersection'?g.tb:g.parameter(joint,g.b),movements=old.map(p=>Math.hypot(p[0]-joint[0],p[1]-joint[1])) as [number,number];
 if(!joint.every(Number.isFinite)||movements.some(d=>d>maximum+Number.EPSILON*64*Math.max(1,maximum)))throw new CadDraftWallCornerError('limit',movements);
 let candidates:[CadWall,CadWall];try{candidates=[cadDraftWallEndpointAtParameter(first,endpoints[0],ta),cadDraftWallEndpointAtParameter(second,endpoints[1],tb)];}catch(error){throw new CadDraftWallCornerError(error instanceof CadDraftWallBoundaryError&&error.reason==='wall_openings'?'openings':'geometry');}
 const axes=candidates.map(axis),ends=axes.map((line,index)=>line.points[endpoints[index]==='start'?0:1]);if(Math.hypot(ends[0]![0]-ends[1]![0],ends[0]![1]-ends[1]![1])>1e-8||Math.max(...axes[0]!.z,...axes[1]!.z)-Math.min(...axes[0]!.z,...axes[1]!.z)>1e-8)throw new CadDraftWallCornerError('geometry');
 if(g.kind==='collinear'){const far=axes.map((line,index)=>line.points[endpoints[index]==='start'?1:0]);if((far[0]![0]-joint[0])*(far[1]![0]-joint[0])+(far[0]![1]-joint[1])*(far[1]![1]-joint[1])>=0)throw new CadDraftWallCornerError('overlap');}
 const footprints=(walls:readonly CadWall[])=>walls.map(wall=>cadDraftPath(wall)!.footprint);
 return {candidates,joint,movements,kind:g.kind,changed:movements.some(d=>d>g.epsilon),beforeLengthM:g.a.length+g.b.length,afterLengthM:axes.reduce((sum,line)=>sum+line.length,0),beforeFootprintM2:cadWallFootprintUnionArea(footprints([first,second])),afterFootprintM2:cadWallFootprintUnionArea(footprints(candidates))};
}
export function cadDraftWallCornerCopy(locale='en-US'){
 const zh=locale.startsWith('zh');return {title:zh?'墙轴线连接':'Connect wall axes',first:zh?'第一面墙端点':'First wall endpoint',second:zh?'第二面墙端点':'Second wall endpoint',start:zh?'起点':'Start',end:zh?'终点':'End',maximum:zh?'最大端点调整距离':'Maximum endpoint adjustment',apply:zh?'应用墙轴线连接':'Apply wall axis connection',hint:zh?'修剪或延伸指定端点至轴线交点；共线小缝在所选端点中点对接。保持墙方向与门窗物理位置，请核对调整距离和预览。':'Trim or extend the chosen endpoints to the axis intersection; collinear gaps meet at their midpoint. Wall directions and physical opening positions are retained. Check the adjustment distances and preview.',intersection:zh?'轴线交点':'Axis intersection',collinear:zh?'共线端点中点':'Collinear endpoint midpoint',unchanged:zh?'指定端点已连接。':'The chosen endpoints are already connected.',rejected:zh?'连接未被接受，原墙线与标注保留，可重试。':'The connection was not accepted. Original walls and measurements are retained; retry is available.',length:zh?'两墙中心线总长':'Total centreline length',area:zh?'两墙投影去重面积':'Combined wall footprint area',errors:zh?{unsupported:'请选择两面有效的水平墙。',elevation:'两面墙的轴线必须位于同一水平标高。',parallel:'轴线平行且不共线，请先调整位置或方向。',overlap:'共线轴线已重叠，或所选端点会形成重叠；请检查端点。',distance:'请输入大于 0 且不超过 100000m 的调整范围。',limit:'交点超出所选端点的最大调整距离。',openings:'调整会截断或移除门窗，请更换端点或调整范围。',geometry:'连接会反转、折叠墙线或产生无效坐标，请更换端点。'}:{unsupported:'Select two valid horizontal walls.',elevation:'Both wall axes must share one horizontal elevation.',parallel:'The axes are parallel and not collinear; adjust position or direction first.',overlap:'Collinear axes overlap, or the chosen endpoints would create overlap. Check endpoints.',distance:'Enter an adjustment limit above 0 and no more than 100000m.',limit:'The intersection exceeds the endpoint adjustment limit.',openings:'The adjustment would cut or remove an opening. Choose another endpoint or limit.',geometry:'The connection would reverse/collapse a wall axis or produce invalid coordinates. Check endpoints.'}};
}
