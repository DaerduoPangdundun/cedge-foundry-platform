import {Button,Callout} from '@blueprintjs/core';
import {useEffect,useRef,useState} from 'react';
import type {CadWallOpeningCandidate,CadWallOpeningCandidatePage} from '../native/cadMcpQuantities';
import {cadQuantityFailureText} from './cadQuantityFailureText';

const rank=(items:CadWallOpeningCandidate[])=>[...items].sort((a,b)=>{
  if(a.wallDistance&&b.wallDistance)return a.wallDistance.raw-b.wallDistance.raw;
  return Number(Boolean(b.wallDistance))-Number(Boolean(a.wallDistance));
});
const distanceDisplay=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4,useGrouping:false});
const distanceText=({raw,meters}:{raw:number;meters?:number})=>`${distanceDisplay.format(meters??raw)} ${meters===undefined?'图纸单位':'m'}`;

export function CadWallOpeningCandidates({layout,disabled,assignedHandles,read,authorize,onLocate,onAssign}: {
  layout: string;
  disabled: boolean;
  assignedHandles: ReadonlySet<string>;
  read: (offset:number,snapshot:string|undefined,signal:AbortSignal)=>Promise<CadWallOpeningCandidatePage>;
  authorize: (signal:AbortSignal)=>Promise<void>;
  onLocate?: (handle:string)=>void;
  onAssign: (opening:{handle:string;reference:string})=>void;
}) {
  const flight=useRef<AbortController>();
  const [pages,setPages]=useState<CadWallOpeningCandidatePage[]>([]);
  const [index,setIndex]=useState(0);
  const [rankedLayout,setRankedLayout]=useState(false);
  const [loading,setLoading]=useState(false);
  const [failure,setFailure]=useState('');
  const page=pages[index];
  useEffect(()=>()=>flight.current?.abort(),[]);

  function withhold(error:unknown){
    setPages([]);setIndex(0);setRankedLayout(false);
    setFailure(cadQuantityFailureText(error));
  }

  async function revisit(target:number){
    if(disabled||flight.current||!pages[target])return;
    const controller=new AbortController();
    flight.current=controller;setLoading(true);setFailure('');
    try {
      await authorize(controller.signal);
      if(!controller.signal.aborted)setIndex(target);
    }catch(error){
      if(!controller.signal.aborted)withhold(error);
    }finally{
      if(flight.current===controller){flight.current=undefined;if(!controller.signal.aborted)setLoading(false);}
    }
  }

  async function load(offset:number) {
    if(disabled||flight.current)return;
    const controller=new AbortController();
    flight.current=controller;setLoading(true);setFailure('');
    try {
      const next=await read(offset,page?.snapshot,controller.signal);
      if(controller.signal.aborted)return;
      if(next.offset!==offset||page&&(next.total!==page.total||next.snapshot!==page.snapshot))
        throw Error('Opening candidate source page changed');
      if(offset===0&&next.canRankByWallDistance&&next.total<=32){
        const items=[...next.items];
        let more=next.next;
        for(let reads=0;more!==null&&reads<5;reads++){
          const continuation=await read(more,next.snapshot,controller.signal);
          if(controller.signal.aborted)return;
          if(continuation.total!==next.total||continuation.snapshot!==next.snapshot||continuation.offset!==more)
            throw Error('Opening candidate source page changed');
          items.push(...continuation.items);more=continuation.next;
        }
        if(more===null&&(items.length!==next.total||new Set(items.map(item=>item.id)).size!==next.total))
          throw Error('Opening candidate source rows changed');
        if(more===null&&items.some(item=>item.wallDistance)){
          const sorted=rank(items),batches:CadWallOpeningCandidatePage[]=[];
          for(let start=0;start<sorted.length;start+=8){
            batches.push({...next,offset:start,items:sorted.slice(start,start+8),next:start+8<sorted.length?start+8:null});
          }
          setRankedLayout(true);setIndex(0);setPages(batches);return;
        }
      }
      setIndex(pages.length);setPages([...pages,{...next,items:rank(next.items)}]);
    } catch (error) {
      if(!controller.signal.aborted)withhold(error);
    } finally {
      if(flight.current===controller){flight.current=undefined;if(!controller.signal.aborted)setLoading(false);}
    }
  }

  return <section className="cad-wall-opening-candidates" aria-label="同布局洞口候选">
    <h4>同布局洞口候选</h4>
    <p>在 {layout} 查找原图中的门窗符号。确认归属后，仍需填写实测尺寸或扣减面积。</p>
    {!page&&<Button small icon="search" text="查找洞口候选" loading={loading} disabled={disabled} onClick={()=>void load(0)}/>}
    {failure&&<Callout intent="warning" title="无法读取本图的洞口候选">{failure}</Callout>}
    {page&&<>
      {page.items.some(item=>item.wallDistance)&&<p>{rankedLayout?'本布局按距离排序':'本页按距离排序'}。距离按符号锚点到原图重叠墙段的二维投影计算，归属需人工确认。</p>}
      {page.items.length?<ul>{page.items.map(item=>{
        const {handle}=item;
        const selectable=/^[A-F0-9]{1,16}$/u.test(handle);
        const assigned=assignedHandles.has(handle);
        return <li key={item.id}>
          <div><strong>{item.label}</strong><span title={item.layer}>{[handle,item.layer].filter(Boolean).join(' · ')}</span>
            {item.wallDistance&&<span>{distanceText(item.wallDistance)} · {item.anchorBasis==='hinge'?'转轴':item.anchorBasis==='symbol_bounds_center'?'符号外框中心':'锚点'}到重叠墙段</span>}
            {item.wallProjection&&<span>
              {item.wallProjection.position==='beyond_end'?`越过重叠段端点 ${distanceText(item.wallProjection.beyondEnd)}`:
                item.wallProjection.position==='at_end'?'转轴投影落在重叠段端点':'转轴投影落在重叠段内'}
              {' · 侧距 '}{distanceText(item.wallProjection.offset)}
            </span>}
            {item.anchorBasis==='multiple_placements'&&<span>多重放置，需逐个核对</span>}
            {item.parallelLeafHandles?.length?<span>与墙线平行的符号线 {item.parallelLeafHandles.join(' / ')}</span>:null}
          </div>
          {onLocate&&selectable&&<Button small minimal icon="locate" aria-label={`在原图定位候选 ${handle}`} disabled={disabled||loading} onClick={()=>onLocate(handle)}/>}
          <Button small minimal text={assigned?'已列入':'归入本墙'} aria-label={`${assigned?'已列入':'归入本墙'} ${handle}`} disabled={disabled||loading||!selectable||assigned}
            onClick={()=>onAssign({handle,reference:`${item.label.slice(0,1980)} · ${handle}`})}/>
        </li>;
      })}</ul>:<p>此布局未找到可列出的门窗符号。</p>}
      {page.total>page.items.length&&<div className="cad-wall-opening-pages">
        <Button small minimal icon="chevron-left" aria-label="上一页洞口候选" disabled={disabled||loading||index===0} onClick={()=>void revisit(index-1)}/>
        <span>{page.offset+1}–{page.offset+page.items.length} / {page.total}</span>
        <Button small minimal icon="chevron-right" aria-label="下一页洞口候选" loading={loading} disabled={disabled||page.next===null} onClick={()=>{
          if(pages[index+1])void revisit(index+1);
          else if(page.next!==null)void load(page.next);
        }}/>
      </div>}
    </>}
  </section>;
}
