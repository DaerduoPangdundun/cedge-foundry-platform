import {useMemo,useState} from "react";
import {parseCadReviewDocument} from "#shared/applications";
import {AgentRunCadPreview} from "../../agent-studio/editor/AgentRunCadPreview";
import type {CadEvidencePreview} from "../../agent-studio/editor/CadAnnotationGeometry";
import {useI18n} from "../../../i18n/context";
import {publicResultShareCopy,publicResultShareBackgroundCopy} from "../publicResultShareCopy";
import type {PublicResultShareRendererProps} from "../publicResultShareCapabilities";
import {drawingReviewShareBackground} from "./DrawingReviewShareBackground";
import {PUBLIC_RESULT_SHARE_IMAGE_BYTES} from "../publicResultShareImage";
import type {CadReviewRasterTransport} from "../../agent-studio/editor/CadReviewRaster";

type Row={markId:string;kind:string;categoryName:string;color:string;text:string;tags:string[];quantity:string|null;unit:string;basis:"manual"|"native_review_copy";quantityBasis:string;quantityEligible:boolean;nativeQuantity?:string|null;nativeUnit?:string};
function drawingReviewPublicPayload(payload:Record<string,unknown>){
  if(payload.schemaVersion!==1||typeof payload.backgroundIncluded!=="boolean"||Object.keys(payload).some(key=>!["schemaVersion","backgroundIncluded","background","document","measurements"].includes(key))||!Array.isArray(payload.measurements)||payload.measurements.length>200)throw new Error("Invalid public review.");
  const document=parseCadReviewDocument(payload.document);
  const background=drawingReviewShareBackground(payload,document.coordinateFrame);
  if(document.versions.length||document.current.marks.some(mark=>mark.source)||document.current.categories.some(category=>category.hidden))throw new Error("Public review contains private source or version data.");
  const ids=new Set(document.current.marks.map(mark=>mark.id)),rowIds=new Set<string>();
  const rows=payload.measurements.map(value=>{const row=value as Row;
    if(!row||typeof row!=="object"||!ids.has(row.markId)||rowIds.has(row.markId)||typeof row.categoryName!=="string"||typeof row.text!=="string"||!Array.isArray(row.tags)||row.tags.some(tag=>typeof tag!=="string")
      ||typeof row.quantityEligible!=="boolean"||row.quantity!==null&&typeof row.quantity!=="string"||typeof row.unit!=="string"||!["manual","native_review_copy"].includes(row.basis)
      ||Object.keys(row).some(key=>!["markId","kind","categoryName","color","text","tags","quantity","unit","basis","quantityBasis","quantityEligible","nativeQuantity","nativeUnit"].includes(key)))throw new Error("Invalid public measurement.");
    rowIds.add(row.markId);return row;});
  if(rowIds.size!==ids.size)throw new Error("Missing public measurements.");return {document,rows,background};
}
export function DrawingReviewShareViewer({payload,imageAccess}:PublicResultShareRendererProps){
  const i18n=useI18n(),copy=publicResultShareCopy(i18n.locale),[focus,setFocus]=useState<string>();
  let payloadKey:string;try{payloadKey=JSON.stringify(payload);}catch{payloadKey="invalid";}
  // Identical thirty-second access revalidations do not reset the user's camera or refetch the same image.
  const result=useMemo(()=>{try{return drawingReviewPublicPayload(payload);}catch{return null;}},[payloadKey]);
  const scopeCopy=result?.background?publicResultShareBackgroundCopy(i18n.locale):copy.background;
  const rasterTransport=useMemo<CadReviewRasterTransport|undefined>(()=>result?.background&&imageAccess?{payloadUrl:imageAccess.payloadUrl,read:imageAccess.read,onError:imageAccess.onError,
    maxBytes:PUBLIC_RESULT_SHARE_IMAGE_BYTES,sizeBytes:result.background.sizeBytes,pixelWidth:result.background.pixelWidth,pixelHeight:result.background.pixelHeight}:undefined,[result,imageAccess]);
  const preview=useMemo<CadEvidencePreview|null>(()=>result?{kind:"cad_evidence_scene",scene:{version:"cad-scene.v1",layers:[],model:[],blocks:[]},fileName:copy.title,relativePath:"",drawingSourceSha256:result.document.sourceSha256,reachableEntityCount:0,layerCount:0,caption:scopeCopy,
    ...(result.background&&imageAccess?{documentPage:result.document.coordinateFrame,raster:{width:result.background.width,height:result.background.height,payloadUrl:imageAccess.payloadUrl,payloadSha256:result.background.payloadSha256}}:{})}:null,[result,copy,scopeCopy,imageAccess]);
  if(!result||!preview||result.background&&!rasterTransport)return <p role="alert">{copy.unavailable}</p>;
  return <section aria-label={copy.readOnly}>
    <p className="public-result-share__scope">{scopeCopy}</p>
    <div className="public-result-share__viewer"><AgentRunCadPreview preview={preview} embedded rasterTransport={rasterTransport} presentation={{review:{document:result.document,onChange:()=>{},readOnly:true,focusMarkId:focus}}}/></div>
    <div className="public-result-share__table"><table><thead><tr><th>{copy.category}</th><th>{copy.quantity}</th><th>{copy.native}</th><th>{copy.basis}</th><th>{copy.notes}</th></tr></thead>
      <tbody>{result.rows.map(row=><tr key={row.markId}><td><button type="button" aria-pressed={focus===row.markId} onClick={()=>setFocus(row.markId)}>{row.categoryName}</button></td>
        <td>{row.quantityEligible?row.quantity??"—":"—"} {row.unit}</td><td>{row.nativeQuantity??"—"} {row.nativeUnit??""}</td>
        <td>{row.basis==="manual"?copy.manual:copy.copy}{row.quantityBasis==="uncalibrated"?` · ${copy.uncalibrated}`:row.quantityBasis==="invalid_geometry"?` · ${copy.invalid}`:row.quantityBasis==="note"?` · ${copy.note}`:""}</td>
        <td>{row.text}{row.tags.length?` · ${row.tags.join(", ")}`:""}</td></tr>)}</tbody></table>{!result.rows.length?<p>{copy.empty}</p>:null}</div>
  </section>;
}
