import {CadButton,CadTextArea} from "../../../native/NativeCadControls";
import {useState} from 'react';
import type {PdfCompareSide} from '../domain/pdfComparison';
import {pdfSheetPairingConflict,type PdfSheetClue,type PdfSheetPairing} from '../domain/pdfSheetClues';

export function PdfSheetPairingReview({sides,pairing,note,onNote,busy,locale}:{sides:PdfCompareSide[];pairing:PdfSheetPairing;note:string;onNote:(note:string)=>void;busy:boolean;locale:string}){
 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en,[focus,setFocus]=useState(['','']);
 const label=(kind:PdfSheetClue['kind'])=>({drawingId:t('图号','Drawing ID'),title:t('标题','Title'),floor:t('楼层','Floor'),level:t('标高','Level')})[kind];
 const conflict=pdfSheetPairingConflict(pairing);
 return <section className="cad-compare-sheet-review" aria-label={t('图纸配对文字线索','Sheet pairing text clues')}>
  <h3>{t('图纸配对文字线索','Sheet pairing text clues')}</h3>
  <p className={conflict?'cad-compare-pair-warning':'cad-compare-pair-summary'} role={conflict?'alert':undefined}>
   {pairing.status==='conflicting_floor'?t('楼层线索冲突：请核对是否选错页面或图纸版本。','Floor clues conflict. Check whether the selected pages and revisions correspond.')
    :pairing.status==='conflicting_id'?t('图号线索不同：请核对是否属于需要比较的两份图纸。','Drawing ID clues differ. Check whether these are the intended comparison pages.')
    :pairing.status==='same_id_candidate'?t('图号线索一致；仍需核对楼层、内容和版本。','Drawing ID clues agree. Floor, content and revision still need review.')
    :t('当前文字线索不足或有多种对应，请对照两份原图确认。','The current text clues are missing or ambiguous. Review both original pages.')}
  </p>
  <small>{t('以下来自原生文字样本，可能不完整。点击线索可定位整个文字块；范围不代表文字可见性或精确字形。','These native text samples may be incomplete. Select a clue to locate its whole text block; bounds do not prove painted visibility or exact glyph geometry.')}</small>
  <div className="cad-compare-previews">{sides.map((side,i)=>{
   const evidence=side.sheetEvidence,block=evidence?.blocks.find(block=>block.id===focus[i]),bounds=block?.bounds;
   return <article key={i}>
    <figure><figcaption>{i===0?t('原版','Original'):t('修订版','Revised')} · {side.file.name}</figcaption>
     <div className="cad-compare-page" style={{width:`min(100%, ${420*side.frame.width/side.frame.height}px)`,aspectRatio:`${side.frame.width}/${side.frame.height}`}}>
      <img src={side.url} alt={i===0?t('原版图纸预览','Original drawing preview'):t('修订版图纸预览','Revised drawing preview')}/>
      {bounds?<svg viewBox={`0 0 ${side.frame.width} ${side.frame.height}`} aria-hidden="true"><rect x={bounds[0]} y={side.frame.height-bounds[3]} width={bounds[2]-bounds[0]} height={bounds[3]-bounds[1]} fill="#0f62fe15" stroke="#0f62fe" strokeWidth="3"/></svg>:null}
     </div>
    </figure>
    <div className="cad-compare-clues">
     <small>{!evidence?.available?t('原生文字样本不可用，请核对原图。','Native text samples are unavailable. Check the original page.')
      :`${t('文字样本','Text sample')} ${evidence.blocks.length} / ${evidence.textBlockCount}${evidence.truncated?t(' · 样本截断',' · Sample truncated'):''}`}</small>
     {evidence?.clues.length?<ul>{evidence.clues.map((clue,j)=><li key={j}><span>{label(clue.kind)}</span><CadButton disabled={busy} aria-pressed={focus[i]===clue.blockId} aria-label={`${i===0?t('原版','Original'):t('修订版','Revised')} · ${label(clue.kind)} ${clue.value}`} onClick={()=>setFocus(old=>old.map((id,k)=>k===i?clue.blockId:id))}>{clue.value}</CadButton></li>)}</ul>:<p>{t('样本中未找到可用于配对的图号或标题；这不代表原图没有这些信息。','No pairing ID or title was found in this sample. The original page may still contain it.')}</p>}
     {block?<small>{t('已定位文字块','Located text block')} {block.id}</small>:null}
     {evidence?.blocks.length?<details><summary>{t('查看原生文字样本','View native text sample')}</summary><ol>{evidence.blocks.map(block=><li key={block.id}><CadButton disabled={busy} aria-pressed={focus[i]===block.id} onClick={()=>setFocus(old=>old.map((id,k)=>k===i?block.id:id))}>{block.text}</CadButton></li>)}</ol></details>:null}
    </div>
   </article>;
  })}</div>
  {conflict?<label className="cad-compare-pair-note">{t('继续对比的复核说明（至少 10 字）','Review explanation for continuing (at least 10 characters)')}<CadTextArea rows={2} minLength={10} maxLength={500} disabled={busy} value={note} onChange={event=>onNote(event.target.value)}/><small>{t('说明会写入下一次对比的来源复核记录。请先检查两版预览，不会自动确认图纸对应。','The explanation is recorded with the next comparison. Review both previews before explicitly confirming the pairing.')}</small></label>:null}
 </section>;
}
