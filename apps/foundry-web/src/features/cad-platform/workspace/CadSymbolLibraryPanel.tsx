import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import {visitCadModelInserts} from '../native/cadMcpSourcePages';
import {cadProjectDrawingIdentity} from '../modeling/cadProjectDrawingIdentity';
import {readCadSymbolLibrary,cadSymbolReviewer,type CadSymbolLibrary} from '#shared/cad-symbol-library';
import {HiddenFilePicker} from '../../../components/HiddenFilePicker';
import {CadBlockGlyph} from '../drawing/CadBlockGlyph';
import {cadBlockStamp,type CadBlockInsert} from '../drawing/cadDrawingBlocks';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {readCadMcpProjectFile} from '../native/cadMcpFileDownload';
import './CadSymbolLibraryPanel.css';

type Props={
 builtin:CadSymbolLibrary;zh:boolean;insert?:CadBlockInsert;projectId:string;
 files:CadProjectDrawing[];canEdit:boolean;busy:boolean;onSave:(file:File)=>Promise<CadProjectDrawing|undefined>;
};
const limit=2_000_000;
export function CadSymbolLibraryPanel({builtin,zh,insert,projectId,files,canEdit,busy,onSave}:Props){
 const t=(cn:string,en:string)=>zh?cn:en;
 const [library,setLibrary]=useState(builtin),[query,search]=useState(''),[turns,rotate]=useState(0),[scale,resize]=useState(1);
 const [message,notify]=useState(''),[loading,setLoading]=useState(false);
 const input=useRef<HTMLInputElement>(null),flight=useRef<AbortController>();
 useEffect(()=>()=>flight.current?.abort(),[]);
 const available=files.filter(f=>/\.symbols\.json$/i.test(f.name));
 const term=query.trim().toLowerCase();
 const symbols=library.symbols.filter(s=>[s.key,s.prefix,s.zh,s.en,...s.aliases].some(v=>v.toLowerCase().includes(term)));
 async function load(file:File|CadProjectDrawing){
  insert?.();flight.current?.abort();const ctrl=flight.current=new AbortController();setLoading(true);notify('');
  try{
   if((file instanceof File?file.size:file.sizeBytes??0)>limit)throw Error();
   const bytes=file instanceof File?await file.arrayBuffer():await readCadMcpProjectFile(projectId,file,ctrl.signal);
   if(ctrl.signal.aborted)return;
   if(bytes.byteLength>limit)throw Error();
   const pack=readCadSymbolLibrary(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
   if([builtin,library].some(old=>old.id===pack.id&&pack.revision<=old.revision&&JSON.stringify(old)!==JSON.stringify(pack))){
    notify(t('同名图库有改动时请提高版本号。','Use a higher revision for changes to an existing library.'));return;
   }
   setLibrary(pack);search('');
  }catch{if(!ctrl.signal.aborted)notify(t('图库无效或超过 2 MB，已保留当前图库。','Invalid library or over 2 MB. Current library retained.'));}
  finally{if(!ctrl.signal.aborted)setLoading(false);}
 }
 const exportPack=()=>new File([JSON.stringify(library,null,2)],[library.id,'-v',library.revision,'.symbols.json'].join(''),{type:'application/json'});
 return <section className="cad-symbol-library" aria-label={t('二维符号库','2D symbol library')}>
  <div>
   <InputGroup small leftIcon="search" placeholder={t('搜索符号或代号','Search name or code')} aria-label={t('搜索符号','Find symbol')} value={query} onChange={e=>search(e.target.value)}/>
   <HTMLSelect aria-label={t('符号比例','Symbol scale')} value={scale} onChange={e=>{insert?.();resize(Number(e.target.value));}}
    options={[0.1,0.5,1,2,5,10,50,100,500,1000].map(v=>({label:v+'×',value:v}))}/>
   <Button small icon="rotate-page" text={turns*90+'°'} onClick={()=>{insert?.();rotate((turns+1)%4);}} aria-label={t('顺时针旋转 90°','Rotate clockwise 90°')}/>
   <span>{library.id} · v{library.revision}</span>
  </div>
  <div className="cad-symbol-grid">
   {symbols.map(s=>{
    const radius=Math.max(1,...s.lines.flatMap(l=>l.map(Math.abs)),...s.circles.map(([x,y,r])=>Math.max(Math.abs(x),Math.abs(y))+r));
    const name=t(s.zh,s.en);
    return <Button key={s.key} minimal disabled={!canEdit||!insert||loading||busy} aria-label={t('放置','Place ')+name}
     title={name+' · '+t('连接点 ','Ports ')+Object.keys(s.ports).join(', ')}
     onClick={()=>notify(insert?.(cadBlockStamp(library,s,scale,turns))?
      '':
      t('先结束当前操作，并选择可编辑图层。','Finish the current edit and choose an editable layer.'))}>
     <svg width="48" height="44" viewBox="-24 -22 48 44" aria-hidden="true">
      <CadBlockGlyph definition={s} zoom={17/radius} turns={turns} ports/>
     </svg>
     <span>{name}</span><small>{s.prefix}</small>
    </Button>;
   })}
   {!symbols.length&&<span>{t('未找到符号','No matches')}</span>}
  </div>
  <div role="status">{message||t('蓝点表示图上的连接点。单击符号，再单击画布。','Blue dots mark connection points. Pick a symbol, then click the drawing.')}</div>
  <div>
   <HiddenFilePicker inputRef={input} label={t('选择图库文件','Choose library file')} accept=".json" disabled={loading} onFile={load}/>
   <Button small minimal icon="folder-open" loading={loading} text={t('导入图库','Import library')} onClick={()=>input.current?.click()}/>
   <Button small minimal icon="download" text={t('导出图库','Export library')} onClick={()=>{
    const file=exportPack(),a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
   }}/>
   {available.length>0&&<HTMLSelect aria-label={t('项目图库','Project libraries')} disabled={loading} value="" onChange={e=>{const f=available.find(v=>cadProjectDrawingIdentity(v)===e.target.value);if(f)void load(f);}}>
    <option value="">{t('项目图库','Project libraries')}</option>{available.map(f=><option key={cadProjectDrawingIdentity(f)} value={cadProjectDrawingIdentity(f)}>{f.name}</option>)}
   </HTMLSelect>}
   {library!==builtin&&<Button small minimal disabled={loading} text={t('恢复内置','Use built-in')} onClick={()=>{insert?.();setLibrary(builtin);search('');notify('');}}/>}
   {canEdit&&library!==builtin&&<Button small disabled={loading||busy} text={t('图库另存到项目','Save library copy')} onClick={async()=>{
    const saved=await onSave(exportPack());if(saved)notify(t('图库已保存 · ','Library saved · ')+saved.name);
   }}/>}
  </div>
  <SymbolSourceReview projectId={projectId} files={files} zh={zh} library={library}
   update={canEdit&&!busy&&!loading?pack=>void load(new File([JSON.stringify(pack)],'local.symbols.json')):undefined}/>
 </section>;
}

type ReviewSource={id:string;rows:Record<string,string>[]|null};
function SymbolSourceReview({projectId,files,zh,library,update}:Pick<Props,'projectId'|'files'|'zh'> & {library:CadSymbolLibrary;update?:(pack:CadSymbolLibrary)=>void}){
 const [source,choose]=useState(''),[loaded,setLoaded]=useState<ReviewSource>();
 const [name,chooseName]=useState(''),[key,chooseKey]=useState('');
 const drawings=files.filter(f=>f.sha256&&/\.(dwg|dxf)$/i.test(f.name));
 const file=drawings.find(f=>cadProjectDrawingIdentity(f)===source);
 const id=file?JSON.stringify([projectId,source,file.sha256]):'';
 useEffect(()=>{
  setLoaded(undefined);chooseName('');chooseKey('');
  if(!file)return;
  const ctrl=new AbortController(),rows:Record<string,string>[]=[];
  void visitCadModelInserts(projectId,file,row=>{
   const {entityId,handle,blockName,containerName,rowCount,columnCount}=row;
   rows.push({entityId:entityId!,handle:handle!,blockName:blockName!,containerName:containerName!,rowCount:rowCount!,columnCount:columnCount!});
  },ctrl.signal).then(()=>{
   if(!ctrl.signal.aborted)setLoaded({id,rows});
  },()=>{if(!ctrl.signal.aborted)setLoaded({id,rows:null});});
  return ()=>ctrl.abort();
 },[id,projectId,file]);
 const review=useMemo(()=>{
  if(!loaded||loaded.id!==id||!loaded.rows)return;
  const unmatched=new Map<string,{handle:string;count:number}>();
  const reader=cadSymbolReviewer(library,(name,handle)=>{
   const item=unmatched.get(name);
   if(item)item.count++;else unmatched.set(name,{handle,count:1});
  });
  loaded.rows.forEach(reader.add);
  return {...reader.result(),unmatched};
 },[loaded,library,id]);
 if(!drawings.length)return null;
 const target=library.symbols.find(s=>s.key===key);
 const label=zh?'核对原图块名':'Review drawing blocks';
 const addAlias=()=>{
  if(!target||!review?.unmatched.has(name)||!update)return;
  update({...library,revision:library.revision+1,symbols:library.symbols.map(s=>s===target?{...s,aliases:[...s.aliases,name]}:s)});
  chooseName('');chooseKey('');
 };
 return <div className="cad-symbol-review">
  <HTMLSelect aria-label={label} value={file?source:''} onChange={e=>choose(e.target.value)}>
   <option value="">{label}</option>
   {drawings.map(d=><option key={cadProjectDrawingIdentity(d)} value={cadProjectDrawingIdentity(d)}>{d.name}</option>)}
  </HTMLSelect>
  {file&&(!review?loaded?.id===id&&loaded.rows===null?
   <span role="alert">{zh?'未能完整核对图块，请检查图纸版本或图块数量上限。':'Could not complete the block review. Check drawing revision and size.'}</span>:
   <span>{zh?'正在核对…':'Reading…'}</span>:
   <details>
    <summary>{zh?`名称匹配 ${review.count} / ${review.eligible} · 仅供核对`:`Name matches ${review.count} / ${review.eligible} · Review only`}</summary>
    {review.unmatched.size>0&&<div className="cad-symbol-alias">
     <HTMLSelect aria-label={zh?'未匹配的块名':'Unmatched names'} value={review.unmatched.has(name)?name:''} onChange={e=>chooseName(e.target.value)}>
      <option value="">{zh?'未匹配的块名':'Unmatched names'} ({review.unmatched.size})</option>
      {Array.from(review.unmatched).slice(0,200).map(([n,v])=><option key={n} value={n}>{n} · #{v.handle} × {v.count}</option>)}
     </HTMLSelect>
     {update&&<>
      <HTMLSelect aria-label={zh?'候选符号':'Candidate symbol'} value={target?.key??''} onChange={e=>chooseKey(e.target.value)}>
       <option value="">{zh?'选择候选符号':'Select a symbol'}</option>
       {library.symbols.map(s=><option key={s.key} value={s.key} disabled={s.aliases.length>=32}>{s.prefix} · {zh?s.zh:s.en}</option>)}
      </HTMLSelect>
      <Button small disabled={!target||target.aliases.length>=32||!review.unmatched.has(name)} onClick={addAlias} text={zh?'添加候选别名':'Add candidate alias'}/>
      <small>{zh?'请先核对原图。别名适用于使用此图库的同名图块，仅更新本地副本。':'Check the drawing first. Adds a name hint to this local library copy for any drawing.'}</small>
     </>}
     {review.unmatched.size>200&&<small>{zh?'仅列前 200 个名称。':'Showing the first 200 names.'}</small>}
    </div>}
    {review.candidates.map(row=><div key={row.sourceEntityId}>{row.sourceBlockName} · #{row.sourceHandle} → {row.keys.map(k=>{
     const s=library.symbols.find(d=>d.key===k)!;return zh?s.zh:s.en;
    }).join(' / ')}</div>)}
    {review.truncated&&<small>{zh?'仅列前 200 条候选。':'Showing the first 200 matches.'}</small>}
   </details>)}
 </div>;
}
