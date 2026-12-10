import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import type {CadDrawingBezierHandleType} from './cadDrawingBezierHandles';
import {cadDrawingSplineWorldArea} from './cadDrawingSplineArea';
import {cadDrawingBezierNodes,cadDrawingSetSplineClosed} from './cadDrawingBezier';
import { useEffect, useLayoutEffect, useRef, useMemo, useState } from 'react';
import { Button,HTMLSelect } from '@blueprintjs/core';
import { CadDrawingLengthField } from './CadDrawingProperties';
import { cadDrawingSplineWorldLength } from './cadDrawingSplineLength';
import { cadDrawingSplineControlPoints, cadDrawingSplineWithWorldControls,cadDrawingBezierWithWorldControls,cadDrawingBezierOppositeHandle,cadDrawingSetBezierHandleType,cadDrawingBezierEndpointControls,cadDrawingSetBezierEndpointWorldPoint,cadDrawingSetBezierEndpointHandleType } from './cadDrawingSplineControls';
import type { CadDrawingDocument, CadDrawingEntity, CadDrawingPoint as Point } from './cadDrawingDocument';
type Spline = Extract<CadDrawingEntity, {
    kind: 'spline';
}>;
export function CadDrawingSplineProperties({ bezierHandles=false,onBezierControlSelect,onBezierViewChange,editContextKey,document, entity, editable, locale, onUpdate, onError }: {
    bezierHandles?:boolean;onBezierControlSelect?:(entityId:string,index:number)=>boolean;onBezierViewChange?:(nodes:boolean)=>void;editContextKey?:string;
    document: CadDrawingDocument;
    entity: Spline;
    editable: boolean;
    locale: string;
    onUpdate: (entity: CadDrawingEntity) => boolean;
    onError?: (message: string) => void;
}) {
    const zh = locale.startsWith('zh'), unit = document.displayUnit ?? 'm', factor = unit === 'mm' ? 1000 : unit === 'cm' ? 100 : 1;
    const owner=useMemo(()=>({document,entity,editable,editContextKey,documentKey:JSON.stringify(document)}),[document,entity,editable,editContextKey]),committedOwner=useRef(owner);
    useLayoutEffect(()=>{committedOwner.current=owner;},[owner]);
    const update=(replacement:CadDrawingEntity)=>committedOwner.current===owner&&editable&&JSON.stringify(document)===owner.documentKey?onUpdate(replacement):false;
    const nodes=useMemo(()=>cadDrawingBezierNodes(entity),[entity]),nodeView=bezierHandles&&nodes!==null;
    const [page, setPage] = useState(0), [measurement, setMeasurement] = useState<{
        owner: Spline;
        value: ReturnType<typeof cadDrawingSplineWorldLength>;
        area?:ReturnType<typeof cadDrawingSplineWorldArea>;
    }>();
    useEffect(() => {
        setPage(0);
    }, [entity.id, entity.controlPoints.length, document.sourceCopy?.source.fileId]);
    useEffect(() => {
        let current = true;
        try {
            const value = cadDrawingSplineWorldLength(entity),area=entity.closed?cadDrawingSplineWorldArea(entity):undefined;
            if (current)
                setMeasurement({ owner: entity, value,area });
        }
        catch (error) {
            if (current)
                setMeasurement({ owner: entity, value: { value: null, method: 'unavailable', reason: error instanceof Error ? error.message : String(error) } });
        }
        return () => {
            current = false;
        };
    }, [entity]);
    const area=measurement?.owner===entity?measurement.area:undefined;
    const value = measurement?.owner === entity ? measurement.value : undefined, points = useMemo(() => cadDrawingSplineControlPoints(entity), [entity]), lastPage = Math.max(0, Math.ceil(nodeView?nodes.length/8:points.length/25) - 1), currentPage = Math.min(page, lastPage);
    const change = (index: number, axis: 0 | 1, coordinate: number) => {
        if (!editable)
            return false;
        try {
            const point: Point = [...points[index]!];
            point[axis] = coordinate;
            return update((nodeView?cadDrawingBezierWithWorldControls:cadDrawingSplineWithWorldControls)(entity,new Map([[index,point]])));
        }
        catch (error) {
            onError?.(error instanceof Error ? error.message : String(error));
            return false;
        }
    };
    const endpointControls=useMemo(()=>cadDrawingBezierEndpointControls(entity),[entity]);
    const changeEndpoint=(nodeIndex:number,side:'left'|'right',axis:0|1,value:number)=>{
        if(!editable)return false;
        const control=endpointControls.find(control=>control.nodeIndex===nodeIndex&&control.side===side);
        if(!control)return false;
        const point:Point=[...control.point];point[axis]=value;
        try{return update(cadDrawingSetBezierEndpointWorldPoint(entity,nodeIndex,side,point));}catch(error){onError?.(error instanceof Error?error.message:String(error));return false;}
    };
    const changeClosed=()=>{
        if(committedOwner.current!==owner||!editable)return false;
        try{return update(cadDrawingSetSplineClosed(entity,!entity.closed));}catch(error){onError?.(error instanceof Error?error.message:String(error));return false;}
    };
    return <section className="cad-drawing-spline-properties" aria-label={zh ? '样条属性' : 'Spline properties'}>
  <dl className="cad-drawing-measurements"><div><dt>{zh ? '次数' : 'Degree'}</dt><dd>{entity.degree}</dd></div><div><dt>{zh ? '控制点' : 'Control points'}</dt><dd>{points.length}</dd></div><div><dt>{zh ? '曲线长度' : 'Curve length'}</dt><dd>{value?.value === null ? zh ? '未能量测' : 'Unavailable' : value ? cadDrawingFormatNumber(value.value! * factor,locale) + ' ' + unit : zh ? '正在量测' : 'Measuring'}</dd></div><div><dt>{zh ? '量测方法' : 'Measurement method'}</dt><dd>{value?.method}</dd></div>{value?.reason && <div><dt>{zh ? '量测说明' : 'Measurement note'}</dt><dd>{value.reason}</dd></div>}</dl>
  {entity.closed&&<div aria-label={zh?'样条代数面积':'Spline algebraic area'}><dl className="cad-drawing-measurements">
   <div><dt>{zh?'代数面积绝对值':'Absolute algebraic area'}</dt><dd>{area===undefined?(zh?'计算中':'Measuring'):area.value===null?(zh?'不可用':'Unavailable'):cadDrawingFormatNumber(area.value*factor*factor,locale)+' '+unit+'²'}</dd></div>
   <div><dt>{zh?'面积方法':'Area method'}</dt><dd style={{overflowWrap:'anywhere'}}>{area?.method}</dd></div>
   {area?.errorEstimate!==undefined&&<div><dt>{zh?'面积数值误差估计':'Area numerical error estimate'}</dt><dd>{cadDrawingFormatNumber(area.errorEstimate*factor*factor,locale)} {unit}²</dd></div>}
   {area?.reason&&<div><dt>{zh?'面积状态':'Area status'}</dt><dd>{area.reason}</dd></div>}
  </dl><p>{zh?'面积为闭合曲线有向积分的绝对值。自交按代数面积计算。数值误差估计反映积分细分差异。':'Area is the absolute signed integral of the closed curve. Self-intersections use algebraic area. Error estimates describe numerical quadrature discrepancy.'}</p></div>}
  <Button small disabled={!editable} onClick={changeClosed}>{entity.closed?(zh?'打开曲线并保留当前形状':'Open curve and keep shape'):(zh?'闭合曲线':'Close curve')}</Button>
  {entity.sourceReconstruction?.kind === 'source-bulge-reconstruction' ? <div role="note" aria-label={zh ? '样条重建来源' : 'Spline reconstruction provenance'}>
    <p>{zh ? '由源圆弧路径重建为有理样条，当前量测使用可编辑曲线。' : 'Created as a rational spline from source circular-arc edges. Measurements use the editable curve.'}</p>
    <dl className="cad-drawing-measurements"><div><dt>{zh ? '重建方法' : 'Reconstruction method'}</dt><dd style={{overflowWrap:'anywhere'}}>{entity.sourceReconstruction.method}</dd></div>
    <div><dt>{zh ? '源边数' : 'Source edges'}</dt><dd>{entity.sourceReconstruction.sourceEdgeCount}</dd></div>
    <div><dt>{zh ? '贝塞尔分段数' : 'Bezier spans'}</dt><dd>{entity.sourceReconstruction.bezierSpanCount}</dd></div>
    <div><dt>{zh ? '创建时最大位置误差上界（米）' : 'Creation-time position error bound (m)'}</dt><dd>{cadDrawingFormatNumber(entity.sourceReconstruction.maxDeviationMetres,locale)} m</dd></div></dl>
  </div> : entity.sourceReconstruction ? <div role="note" aria-label={zh ? '样条重建来源' : 'Spline reconstruction provenance'}>
    <p>{zh ? `创建时由 ${entity.sourceReconstruction.fitPointCount} 个源拟合点重建，当前量测使用可编辑曲线。` : `Created from ${entity.sourceReconstruction.fitPointCount} source fit points. Measurements use the editable curve.`}</p>
    <dl className="cad-drawing-measurements"><div><dt>{zh ? '重建方法' : 'Reconstruction method'}</dt><dd>{entity.sourceReconstruction.method}</dd></div>
    <div><dt>{zh ? '起点条件' : 'Start condition'}</dt><dd>{entity.sourceReconstruction.endpointConditions.start === 'natural' ? zh ? '自然' : 'Natural' : zh ? '切向约束' : 'Clamped'}</dd></div>
    <div><dt>{zh ? '终点条件' : 'End condition'}</dt><dd>{entity.sourceReconstruction.endpointConditions.end === 'natural' ? zh ? '自然' : 'Natural' : zh ? '切向约束' : 'Clamped'}</dd></div></dl>
    <p>{zh ? '控制点采用图纸坐标和文档单位。重建曲线使用分段单位贝塞尔参数域，来源信息保留创建时记录。' : 'Control points use drawing coordinates and document units. The reconstructed curve uses piecewise unit Bezier parameters. Provenance records its creation.'}</p>
  </div> : <p>{zh ? '控制点使用图纸坐标和文档单位；节点参数保留原始取值。' : 'Control points use drawing coordinates and document units. Knot parameters retain their original values.'}</p>}
  {nodes&&onBezierViewChange&&<label className="cad-drawing-field"><span>{zh?'曲线编辑':'Curve editing'}</span><HTMLSelect aria-label={zh?'曲线编辑视图':'Curve edit view'} value={nodeView?'nodes':'controls'} options={[{value:'nodes',label:zh?'贝塞尔节点与控制柄':'Bezier nodes and handles'},{value:'controls',label:zh?'原始控制点':'Raw control points'}]} onChange={event=>{if(committedOwner.current===owner)onBezierViewChange(event.target.value==='nodes');}}/></label>}
  {nodeView&&<p>{zh?'节点编辑会更新相邻控制柄。':'Node edits update attached handles.'}</p>}
  {lastPage > 0 && <nav aria-label={zh ? '控制点分页' : 'Control point pages'}><Button small minimal icon="chevron-left" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}/><span>{currentPage + 1} / {lastPage + 1}</span><Button small minimal icon="chevron-right" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}/></nav>}
  {nodeView?nodes.slice(currentPage*8,(currentPage+1)*8).map(node=><section className="cad-drawing-point" key={node.index} data-bezier-property-node={node.index}>
   <strong>{zh?'节点':'Node'} {node.index+1}</strong>{onBezierControlSelect&&<Button small minimal aria-label={`${zh?'选择节点':'Select node'} ${node.index+1}`} disabled={!editable} onClick={()=>{if(committedOwner.current===owner&&JSON.stringify(document)===owner.documentKey)onBezierControlSelect(entity.id,node.anchor);}}>{zh?'选择':'Select'}</Button>}
   {([['node',node.anchor],['left',node.left],['right',node.right]] as const).map(([role,index])=>{
    const endpoint=role!=='node'&&index===undefined?endpointControls.find(control=>control.nodeIndex===node.index&&control.side===role):undefined;
    const point=index===undefined?endpoint?.point:points[index];
    if(!point)return null;
    const label=role==='node'?'':role==='left'?(zh?'左控制柄':'left handle'):(zh?'右控制柄':'right handle');
    return <div key={role}>
     {role!=='node'&&<><span>{index===undefined?(zh?'端点备用控制柄':'Endpoint continuation handle'):label}</span><HTMLSelect aria-label={`${zh?'节点':'Node'} ${node.index+1} ${role} handle type`} value={entity.bezierHandles?.[node.index]?.[role]??'free'} disabled={!editable} options={[{value:'auto',label:zh?'自动':'Automatic'},{value:'vector',label:zh?'矢量':'Vector'},{value:'aligned',label:zh?'对齐':'Aligned'},{value:'free',label:zh?'自由':'Free'}]} onChange={event=>{try{update(index===undefined?cadDrawingSetBezierEndpointHandleType(entity,node.index,role,event.target.value as CadDrawingBezierHandleType):cadDrawingSetBezierHandleType(entity,[index],event.target.value as CadDrawingBezierHandleType));}catch(error){onError?.(error instanceof Error?error.message:String(error));}}}/></>}
     {([0,1] as const).map(axis=><CadDrawingLengthField key={axis} owner={document} unit={unit} disabled={!editable} label={`${zh?'节点':'Node'} ${node.index+1} ${index===undefined?'endpoint ':''}${label}${label?' ':''}${axis===0?'X':'Y'}`} value={point[axis]} onCommit={value=>index===undefined&&role!=='node'?changeEndpoint(node.index,role,axis,value):change(index!,axis,value)}/>)}
     {role!=='node'&&index!==undefined&&node.left!==undefined&&node.right!==undefined&&<div>{(['align-opposite','mirror-opposite'] as const).map(command=><Button key={command} small minimal disabled={!editable} text={command==='align-opposite'?(zh?'对齐对侧控制柄':'Align opposite handle'):(zh?'镜像对侧控制柄':'Mirror opposite handle')} onClick={()=>{try{update(cadDrawingBezierOppositeHandle(entity,index,command));}catch(error){onError?.(error instanceof Error?error.message:String(error));}}}/>)}</div>}
    </div>;
   })}
  </section>):points.slice(currentPage * 25, (currentPage + 1) * 25).map((point, offset) => {
        const index = currentPage * 25 + offset;
        return <div className="cad-drawing-point" key={index}><strong>{zh ? '控制点' : 'Control'} {index + 1}</strong>{([0, 1] as const).map(axis => <CadDrawingLengthField key={axis} owner={document} label={`${zh ? '控制点' : 'Control'} ${index + 1} ${axis === 0 ? 'X' : 'Y'}`} value={point[axis]} unit={unit} disabled={!editable} onCommit={value => change(index, axis, value)}/>)}</div>;
    })}
 </section>;
}
export function CadDrawingSplineMeasurements({ entities, locale, unit }: {
    entities: readonly Spline[];
    locale: string;
    unit: 'm' | 'mm' | 'cm';
}) {
    const [measured, setMeasured] = useState<{
        owner: readonly Spline[];
        values: ReturnType<typeof cadDrawingSplineWorldLength>[];
        areas:ReturnType<typeof cadDrawingSplineWorldArea>[];
    }>();
    useEffect(() => {
        let current = true;
        const values = entities.map(entity => {
            try {
                return cadDrawingSplineWorldLength(entity);
            }
            catch (error) {
                return { value: null, method: 'unavailable', reason: error instanceof Error ? error.message : String(error) };
            }
        });
        if (current)
            setMeasured({ owner: entities, values,areas:entities.filter(entity=>entity.closed).map(entity=>cadDrawingSplineWorldArea(entity)) });
        return () => {
            current = false;
        };
    }, [entities]);
    const values = measured?.owner === entities ? measured.values : undefined, factor = unit === 'mm' ? 1000 : unit === 'cm' ? 100 : 1, zh = locale.startsWith('zh'), length = values && values.every(value => value.value !== null) ? values.reduce((total, value) => total + value.value!, 0) : null;
    const areas=measured?.owner===entities?measured.areas:undefined,hasClosed=entities.some(entity=>entity.closed),area=areas?.every(value=>value.value!==null)?areas.reduce((sum,value)=>sum+value.value!,0):null,areaEstimate=areas?.every(value=>value.errorEstimate!==undefined)?areas.reduce((sum,value)=>sum+value.errorEstimate!,0):undefined;
    return <dl className="cad-drawing-measurements" data-spline-measurements><div><dt>{zh ? '样条曲线长度' : 'Spline curve length'}</dt><dd>{length === null ? zh ? '未能量测' : 'Unavailable' : cadDrawingFormatNumber(length * factor,locale) + ' ' + unit}</dd></div><div><dt>{zh ? '量测方法' : 'Measurement method'}</dt><dd>{values ? [...new Set(values.map(value => value.method))].join(', ') : zh ? '正在量测' : 'Measuring'}</dd></div>{values?.some(value => value.reason) && <div><dt>{zh ? '量测说明' : 'Measurement note'}</dt><dd>{values.map(value => value.reason).filter(Boolean).join(' ')}</dd></div>}{hasClosed&&<><div><dt>{zh?'代数面积绝对值之和':'Sum of absolute algebraic areas'}</dt><dd>{areas===undefined?(zh?'计算中':'Measuring'):area===null?(zh?'不可用':'Unavailable'):cadDrawingFormatNumber(area*factor*factor,locale)+' '+unit+'²'}</dd></div><div><dt>{zh?'面积方法':'Area method'}</dt><dd style={{overflowWrap:'anywhere'}}>{areas&&[...new Set(areas.map(value=>value.method))].join(', ')}</dd></div>{areaEstimate!==undefined&&<div><dt>{zh?'面积数值误差估计':'Area numerical error estimate'}</dt><dd>{cadDrawingFormatNumber(areaEstimate*factor*factor,locale)} {unit}²</dd></div>}{areas?.some(value=>value.reason)&&<div><dt>{zh?'面积状态':'Area status'}</dt><dd>{areas.map(value=>value.reason).filter(Boolean).join(', ')}</dd></div>}</>}</dl>;
}
