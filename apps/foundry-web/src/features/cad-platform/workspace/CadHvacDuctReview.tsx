import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,Callout,FormGroup,HTMLTable,InputGroup,TextArea} from '@blueprintjs/core';
import {useId,useLayoutEffect,useRef,useState} from 'react';
import {CAD_DUCT_REVIEW_PAGE_SIZE,type CadDuctReviewCalculation,type CadDuctReviewPage,type CadDuctReviewSegment} from '#shared/agents';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadQuantityPins} from '../native/cadMcpQuantities';
import {createCadMcpDuctReview} from '../native/cadMcpDuctReview';
import {cadQuantityFailureText} from './cadQuantityFailureText';
import {cadQuantityNumberDisplay} from './cadQuantityNumberDisplay';
import './CadHvacDuctReview.css';

type ReviewPort=ReturnType<typeof createCadMcpDuctReview>;
type Owner={port:ReviewPort;signal:AbortSignal;active:boolean};
type Draft={width:string;height:string;basis:string};
const dimension=(value:string)=>/^\d{1,5}$/u.test(value)&&Number(value)>0;
const number=(value:string)=>cadQuantityNumberDisplay('normalizedValue',value);

export function CadHvacDuctReview({projectId,file,pins,signal,scopeSignal,onLocate}:{projectId:string;file:CadProjectDrawing;
  pins?:CadQuantityPins;signal:AbortSignal;scopeSignal:AbortSignal;onLocate:(primary:string,context:readonly string[])=>void}){
  const owner=useRef<Owner>();
  const [page,setPage]=useState<CadDuctReviewPage>(),[selected,setSelected]=useState<string>(),[draft,setDraft]=useState<Draft>();
  const [reviews,setReviews]=useState<ReadonlyMap<string,CadDuctReviewCalculation>>(()=>new Map());
  const [busy,setBusy]=useState<'list'|'recalculate'|null>(null),[error,setError]=useState('');
  const field=useId();
  useLayoutEffect(()=>{
    setPage(undefined);setSelected(undefined);setDraft(undefined);setReviews(new Map());setBusy(null);setError('');
    if(!pins||signal.aborted||scopeSignal.aborted)return;
    const local=new AbortController(),lifetime=AbortSignal.any([signal,scopeSignal,local.signal]),client=createPlatformMcpClient(projectId);
    const current={port:createCadMcpDuctReview(client,{projectId,resourceId:file.resourceId,resourceType:'upload-files',
      fileId:file.fileId,sourceSha256:file.sha256,...pins},signal),signal:lifetime,active:false};
    const clear=()=>{if(owner.current===current){setPage(undefined);setSelected(undefined);setDraft(undefined);setReviews(new Map());setBusy(null);setError('');}};
    lifetime.addEventListener('abort',clear,{once:true});owner.current=current;
    return ()=>{if(owner.current===current)owner.current=undefined;lifetime.removeEventListener('abort',clear);local.abort();void client.dispose?.().catch(()=>undefined);};
  },[projectId,file.resourceId,file.fileId,file.sha256,pins?.expectedCatalogSha256,pins?.expectedUnitPolicySha256,pins?.expectedEngineRevision,signal,scopeSignal]);
  const row=page?.rows.find(item=>item.centerlineHandle===selected);
  const review=selected?reviews.get(selected):undefined;
  const visibleReview=review&&draft&&Number(draft.width)===review.declaration.widthMm&&Number(draft.height)===review.declaration.heightMm&&
    draft.basis.trim()===review.declaration.basis?review:undefined;
  async function run<T>(phase:'list'|'recalculate',action:(port:ReviewPort,requestSignal:AbortSignal)=>Promise<T>,publish:(value:T)=>void){
    const current=owner.current;if(!current||current.signal.aborted||current.active)return;
    current.active=true;setBusy(phase);setError('');
    const requestSignal=AbortSignal.any([current.signal,AbortSignal.timeout(90000)]);
    const valid=()=>owner.current===current&&!current.signal.aborted;
    try{const result=await action(current.port,requestSignal);if(valid()&&!requestSignal.aborted)publish(result);}
    catch(cause){if(valid()){
      setError(current.port.admissionUnknown?'提交结果尚未返回，可以继续读取同一任务。':requestSignal.aborted&&current.port.canResume?
        '读取超时，可以继续查询同一个任务。':cadQuantityFailureText(cause));
    }}
    finally{current.active=false;if(valid())setBusy(null);}
  }
  function read(offset?:number){
    void run('list',(port,s)=>offset===undefined||!page?port.open(s):port.page(offset,s,page),result=>{
      setPage(result);setSelected(undefined);setDraft(undefined);
    });
  }
  function locate(segment:CadDuctReviewSegment){
    onLocate(segment.centerlineHandle,[...new Set([...segment.outlineHandles,...segment.annotationHandles])].filter(handle=>handle!==segment.centerlineHandle));
  }
  function pick(segment:CadDuctReviewSegment){
    if(!owner.current||owner.current.signal.aborted||owner.current.active)return;
    const prior=reviews.get(segment.centerlineHandle)?.declaration;
    setSelected(segment.centerlineHandle);setDraft({width:String(prior?.widthMm??segment.widthMm),height:String(prior?.heightMm??segment.heightMm),basis:prior?.basis??''});
    setError('');locate(segment);
  }
  function calculate(){
    if(!page||!row||!draft||!dimension(draft.width)||!dimension(draft.height)||!draft.basis.trim())return;
    const declaration={widthMm:Number(draft.width),heightMm:Number(draft.height),basis:draft.basis.trim()};
    void run('recalculate',(port,s)=>port.recalculate(page,row,declaration,s),result=>{
      setReviews(previous=>new Map(previous).set(row.centerlineHandle,result));
    });
  }
  const disabled=Boolean(busy)||signal.aborted||scopeSignal.aborted||!pins;
  return <details className="cad-hvac-duct-review" data-cad-hvac-duct-review>
    <summary>暖通算量清单</summary>
    <div className="cad-hvac-duct-review__body">
      <p>复核有原图尺寸依据的送风直管。点一段，就能在图上看到中心线、轮廓和规格标注。</p>
      {!page?<Button small icon="th-list" text={owner.current?.port.canResume?'继续读取同一任务':'读取送风直管清单'} loading={busy==='list'}
        disabled={disabled} onClick={()=>read()}/>:null}
      {error&&<Callout compact intent="warning" role="alert">{error}</Callout>}
      {page&&<>
        <p role="status">{page.totalRows?`${page.offset+1}–${page.offset+page.rows.length} / ${page.totalRows} 段`:'这份图未识别到可定位的带标注直管。'}
          {page.omittedRows>0?`另有 ${page.omittedRows} 段缺少可定位标识。`:''}</p>
        {page.rows.length>0?<div className="cad-hvac-duct-review__list"><HTMLTable compact striped aria-label="送风直管清单">
          <thead><tr><th>定位／规格（mm）</th><th>长度（m）</th><th>展开（m²）</th></tr></thead>
          <tbody>{page.rows.map(segment=>{const adjusted=reviews.get(segment.centerlineHandle);return <tr key={segment.centerlineHandle}>
            <td><Button small minimal icon="locate" aria-label={`定位直管 ${segment.centerlineHandle}`} active={selected===segment.centerlineHandle}
              aria-current={selected===segment.centerlineHandle||undefined} disabled={disabled} onClick={()=>pick(segment)}
              text={`${segment.widthMm} × ${segment.heightMm} · ${segment.centerlineHandle}`}/></td>
            <td>{number(segment.lengthMeters)}</td><td>{adjusted?`${number(adjusted.areaSquareMeters)} 待复核`:number(segment.areaSquareMeters)}</td>
          </tr>;})}</tbody>
        </HTMLTable></div>:null}
        {page.totalRows>page.rows.length?<nav className="cad-hvac-duct-review__pager" aria-label="直管清单分页">
          <Button small text="上一页" disabled={disabled||page.offset===0} onClick={()=>read(Math.max(0,page.offset-CAD_DUCT_REVIEW_PAGE_SIZE))}/>
          <Button small text="下一页" disabled={disabled||page.nextOffset===null} onClick={()=>read(page.nextOffset!)}/>
        </nav>:null}
      </>}
      {row&&draft?<form aria-label="当前直管复核" className="cad-hvac-duct-review__editor" onSubmit={event=>{event.preventDefault();void calculate();}}>
        <div className="cad-hvac-duct-review__pager"><strong>直管 {row.centerlineHandle}</strong>
          <Button type="button" small minimal icon="locate" text="再次定位原图" disabled={disabled} onClick={()=>locate(row)}/></div>
        <p>原图截面 {row.widthMm} × {row.heightMm} mm，长度 {number(row.lengthMeters)} m，展开面积 {number(row.areaSquareMeters)} m²。</p>
        <div className="cad-hvac-duct-review__fields">
          <FormGroup label="复核宽度（mm）" labelFor={`${field}-width`}>
            <InputGroup id={`${field}-width`} inputMode="numeric" maxLength={5} value={draft.width} disabled={disabled} onChange={e=>setDraft({...draft,width:e.currentTarget.value})}/>
          </FormGroup>
          <FormGroup label="复核高度（mm）" labelFor={`${field}-height`}>
            <InputGroup id={`${field}-height`} inputMode="numeric" maxLength={5} value={draft.height} disabled={disabled} onChange={e=>setDraft({...draft,height:e.currentTarget.value})}/>
          </FormGroup>
        </div>
        <FormGroup label="修订依据" labelFor={`${field}-basis`}>
          <TextArea id={`${field}-basis`} fill rows={2} maxLength={400} value={draft.basis} disabled={disabled}
            placeholder="例如：复核后的详图编号及标注位置" onChange={e=>setDraft({...draft,basis:e.currentTarget.value})}/>
        </FormGroup>
        <Button type="submit" small intent="primary" text="重算这段直管" loading={busy==='recalculate'} disabled={disabled||!dimension(draft.width)||!dimension(draft.height)||!draft.basis.trim()}/>
        {visibleReview?<Callout compact data-cad-duct-review-result role="status" intent="primary">
          <strong>复核候选 {number(visibleReview.areaSquareMeters)} m²</strong>（与原图相差 {Number(visibleReview.deltaSquareMeters)>0?'+':''}{number(visibleReview.deltaSquareMeters)} m²）
          <p>按原图长度 × 复核后的截面周长计算。待复核，未改原图及原清单。</p>
        </Callout>:review?<p role="status">输入已修改，待重新计算。</p>:null}
      </form>:null}
    </div>
  </details>;
}
