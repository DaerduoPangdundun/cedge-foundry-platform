import {Button, HTMLSelect, InputGroup} from '@blueprintjs/core';
import {useState} from 'react';
import './CadLayerTools.css';

export type CadLayerFilter='all'|'visible'|'hidden';

export function cadLayerMatches(name: string, query: string, visible: boolean, filter: CadLayerFilter) {
  if(filter!=='all'&&visible!==(filter==='visible'))return false;
  const text=name.toLowerCase();
  return query.trim().toLowerCase().split(/\s+/u).every(term=>text.includes(term));
}

const emptyMarks:readonly never[]=[];
export function useCadLayerMarks<Id>(owner:unknown){
  const [state,setState]=useState<{owner:unknown;ids:readonly Id[]}>();
  const ids=state?.owner===owner?state?.ids??emptyMarks:emptyMarks;
  function toggle(id:Id){
    setState(previous=>{
      const current=previous?.owner===owner?previous?.ids??emptyMarks:emptyMarks;
      return {owner,ids:current.includes(id)?current.filter(item=>item!==id):[...current,id]};
    });
  }
  return {ids,toggle,clear:()=>setState(undefined),mark:(items:readonly Id[])=>setState({owner,ids:items})};
}

export function CadLayerMark({name,zh,marked,onToggle}:{name:string;zh:boolean;marked:boolean;onToggle:()=>void}){
  const label=zh?`选择图层 ${name}`:`Select layer ${name}`;
  return <Button minimal small className="cad-layer-mark" icon={marked?'tick':'selection'} active={marked}
    aria-label={label} aria-pressed={marked} title={label} onClick={onToggle}/>;
}

type Props={zh:boolean;query:string;onQuery:(query:string)=>void;shown:number;total:number;blocked?:boolean;
  filter:CadLayerFilter;onFilter:(filter:CadLayerFilter)=>void;marked:number;onMarkFiltered:()=>void;onClearMarks:()=>void;
  onLocate?:()=>void;onIsolate?:()=>void;onRestore?:()=>void;onVisibility:(visible:boolean)=>void};

export function CadLayerTools({zh,query,onQuery,shown,total,blocked,filter,onFilter,marked,onMarkFiltered,onClearMarks,onLocate,onIsolate,onRestore,onVisibility}:Props){
  const t=(cn:string,en:string)=>zh?cn:en;
  const show=marked?t('显示选中图层','Show selected layers'):t('显示筛选图层','Show filtered layers');
  const hide=marked?t('隐藏选中图层','Hide selected layers'):t('隐藏筛选图层','Hide filtered layers');
  const locate=t('定位选中图元的图层','Locate selected object layer');
  const isolate=t('隔离选中图层','Isolate selected layers'),restore=t('恢复隔离前的显隐','Restore layer visibility');
  return <div className="cad-layer-tools">
    <InputGroup small fill leftIcon="search" aria-label={t('搜索图层','Search layers')} placeholder={t('筛选图层名称','Filter layer names')}
      value={query} onChange={event=>onQuery(event.target.value)} rightElement={query?<Button small minimal icon="cross"
        aria-label={t('清除图层筛选','Clear layer filter')} onClick={()=>onQuery('')}/>:undefined}/>
    <div className="cad-layer-tools__filter">
      <HTMLSelect aria-label={t('按显隐筛选图层','Filter by layer visibility')} value={filter}
        onChange={event=>onFilter(event.target.value as CadLayerFilter)} options={[
          {value:'all',label:t('全部图层','All layers')},{value:'visible',label:t('可见图层','Visible layers')},
          {value:'hidden',label:t('隐藏图层','Hidden layers')},
        ]}/>
      <span className="cad-layer-tools__count" aria-label={t('筛选图层数','Filtered layer count')}>{shown} / {total}</span>
    </div>
    <div className="cad-layer-tools__actions">
      <Button small minimal icon="locate" aria-label={locate} title={locate} disabled={!onLocate} onClick={onLocate}/>
      <Button small minimal icon="multi-select" aria-label={t('选中筛选结果','Select filtered layers')} title={t('选中筛选结果','Select filtered layers')}
        disabled={!shown} onClick={onMarkFiltered}/>
      <Button small minimal icon="eye-open" aria-label={show} title={show} disabled={blocked||!(marked||shown)} onClick={()=>onVisibility(true)}/>
      <Button small minimal icon="eye-off" aria-label={hide} title={hide} disabled={blocked||!(marked||shown)} onClick={()=>onVisibility(false)}/>
      {onRestore?<Button small minimal icon="undo" text={t('恢复图层','Restore layers')} aria-label={restore} title={restore} onClick={onRestore}/>
        :<Button small minimal icon="filter-keep" aria-label={isolate} title={isolate} disabled={blocked||!onIsolate} onClick={onIsolate}/>}
      {marked>0&&<Button small minimal icon="cross" text={zh?`已选 ${marked} 层`:`${marked} selected`}
        aria-label={t('清除选中的图层','Clear layer selection')} title={t('清除选中的图层','Clear layer selection')} onClick={onClearMarks}/>}
    </div>
  </div>;
}
