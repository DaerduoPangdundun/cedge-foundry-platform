import {Button, HTMLTable} from '@blueprintjs/core';
import {useMemo,useState} from 'react';
import type {DrawItem} from './CadViewerScene';

function planarLineLength(item:DrawItem) {
  if(item.entity[1]!=='LINE'||item.ancestorHandles.length||item.ancestorInstances?.length)return null;
  const primitive=item.entity[4],tag=primitive[0];
  if(tag!=='L'&&tag!=='L3')return null;
  const [x1,y1,x2,y2]=tag==='L3'?[primitive[1],primitive[2],primitive[4],primitive[5]]:primitive.slice(1,5);
  if(![x1,y1,x2,y2].every(value=>typeof value==='number'&&Number.isFinite(value)))return null;
  const dx=Number(x2)-Number(x1),dy=Number(y2)-Number(y1),[a,b,c,d]=item.matrix;
  const length=Math.hypot(a*dx+c*dy,b*dx+d*dy);
  return Number.isFinite(length)?length:null;
}

export function CadSourceSelectionMeasurements({items,layers,locale,onLocate}:{items:readonly DrawItem[];layers:readonly string[];locale:string;onLocate:(item:DrawItem)=>void}){
  const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
  const [page,setPage]=useState<{items:readonly DrawItem[];index:number}>();
  const lengths=useMemo(()=>items.map(planarLineLength),[items]);
  const total=lengths.reduce<{count:number;length:number}>((sum,value)=>value===null?sum:{count:sum.count+1,length:sum.length+value},{count:0,length:0});
  const format=new Intl.NumberFormat(locale,{maximumFractionDigits:4});
  const start=(page?.items===items?page.index:0)*20;
  return <section aria-label={t('所选原图量测','Source selection measurements')} className="cad-source-selection-measurements">
    <p>{t('选中','Selected')} {items.length} · {t('直线平面长度','Planar line length')} {total.count?format.format(total.length):'—'} {t('图纸单位','drawing units')}
      {total.count!==items.length?` · ${t('已计直线','Measured lines')} ${total.count}`:''}</p>
    <div className="cad-source-selection-measurements__rows"><HTMLTable compact striped>
      <thead><tr><th>{t('原图句柄','Source handle')}</th><th>{t('图层','Layer')}</th><th>{t('平面长度','Planar length')}</th></tr></thead>
      <tbody>{items.slice(start,start+20).map((item,index)=><tr key={start+index}>
        <td><Button small minimal icon="locate" text={item.entity[0]} aria-label={`${t('定位图元','Locate entity')} ${item.entity[0]}`} onClick={()=>onLocate(item)}/></td>
        <td>{layers[item.entity[2]]}</td><td>{lengths[start+index]===null?'—':format.format(lengths[start+index]!)}</td>
      </tr>)}</tbody>
    </HTMLTable></div>
    {items.length>20&&<nav className="cad-source-selection-measurements__pages" aria-label={t('量测分页','Measurement pages')}>
      <Button small minimal icon="chevron-left" aria-label={t('上一页量测','Previous measurement page')} disabled={start===0} onClick={()=>setPage({items,index:start/20-1})}/>
      <span>{start+1}–{Math.min(start+20,items.length)} / {items.length}</span>
      <Button small minimal icon="chevron-right" aria-label={t('下一页量测','Next measurement page')} disabled={start+20>=items.length} onClick={()=>setPage({items,index:start/20+1})}/>
    </nav>}
  </section>;
}
