import {CadButton,CadInput,CadSelect} from "../../native/NativeCadControls";
import {useCadNativeSdk} from "../../native/CadNativeProvider";

import { Glyph } from "./Glyph";
import { saveCsv } from "../domain/workspace";
import { priceCsv } from "../domain/exports";
import { csvMessages } from "../i18n/formatters";

import type { CadWorkspaceModel } from '../hooks/useCadWorkspace';

type Props = { workspace: Pick<CadWorkspaceModel, "bindings" | "run" | "candidate" | "copy" | "displayLabel" | "displayUnit" | "busy" | "reviewCandidate" | "unitPrice" | "setUnitPrice" | "invalidatePriceFor" | "currency" | "setCurrency" | "priceMode" | "setPriceMode" | "priceRestoring" | "settingsFailed" | "calculatePrice" | "workCopy" | "priceRestoreFailed" | "price" | "perform" | "locale"> };

export function PricePanel({ workspace }: Props) {
  const {downloadText}=useCadNativeSdk();

  const { run, candidate, copy, displayLabel, displayUnit, busy, reviewCandidate, unitPrice, setUnitPrice, invalidatePriceFor, currency, setCurrency, priceMode, setPriceMode, priceRestoring, settingsFailed, calculatePrice, workCopy, priceRestoreFailed, price, perform, locale } = workspace;
if (!run || !workspace.bindings.current.tools.includes("agent.calculate_price")) return null;
return <div className="cad-drawer-body cad-price-drawer">{candidate ? <><div className="cad-price-source"><span className="cad-eyebrow">{copy.selected}</span><h3>{displayLabel(candidate)}</h3>
          <strong className="cad-price-quantity">{candidate.quantity ?? copy.unknown} <span>{displayUnit(candidate.unit)}</span></strong><p>{copy.priceHint}</p>
          <label className="cad-check"><CadInput type="checkbox" disabled={busy} checked={Boolean(run.reviews[candidate.id]?.checked)} onChange={event => reviewCandidate(event.target.checked)} />{copy.checkSelected}</label>
          <label className="cad-field">{copy.reviewNotes}<CadInput disabled={busy} value={run.reviews[candidate.id]?.note ?? ""} onChange={event => reviewCandidate(Boolean(run.reviews[candidate.id]?.checked), event.target.value)} /></label>
        </div><div className="cad-price-fields"><div className="cad-field-row"><label className="cad-field">{copy.unitPrice}<CadInput inputMode="decimal" placeholder="0.00" value={unitPrice} disabled={busy} onChange={event => {setUnitPrice(event.target.value); invalidatePriceFor(run, candidate.id);}} /></label>
          <label className="cad-field">{copy.currency}<CadSelect value={currency} disabled={busy} onChange={event => {setCurrency(event.target.value); invalidatePriceFor(run, candidate.id);}}>{["HKD", "CNY", "USD", "EUR"].map(value => <option key={value}>{value}</option>)}</CadSelect></label></div>
          <label className="cad-field">{copy.priceBasis}<CadSelect value={priceMode} disabled={busy} onChange={event => {setPriceMode(event.target.value); invalidatePriceFor(run, candidate.id);}}><option value="provided">{copy.provided}</option><option value="fictional_demo">{copy.fictional}</option></CadSelect></label>
          <CadButton className="cad-button primary" disabled={busy || priceRestoring || !run.reviews[candidate.id]?.checked || candidate.quantity === null || candidate.quantityEligible===false || !candidate.unit || !/^\d+(?:\.\d+)?$/u.test(unitPrice) || settingsFailed} onClick={() => void calculatePrice()}>{copy.calculate}<Glyph name="arrow" size={17} /></CadButton>
          <p className="cad-help">{copy.priceBoundary}</p></div>
          {candidate.reviewMarkId?<p className="cad-help">{candidate.scope==="manual"?workCopy.manualBasis:workCopy.reviewCopy} · {candidate.quantity===null?workCopy.calibrationRequired:candidate.quantityBasis}{candidate.nativeQuantity!==null&&candidate.nativeQuantity!==undefined?` · ${workCopy.originalValue}: ${candidate.nativeQuantity} ${candidate.nativeUnit}`:""}</p>:null}
          {priceRestoring?<p role="status">{workCopy.priceRestoring}</p>:null}{priceRestoreFailed?<p role="alert">{workCopy.priceRestoreFailed}</p>:null}
          {price ? <div className="cad-price-total"><span>{copy.amount}</span><strong>{price.result.currency} {price.result.total}</strong><span>{price.result.priceMode === "fictional_demo" ? copy.fictional : copy.provided}</span><small>{workCopy.priceSaved}</small>
            <CadButton className="cad-button secondary small" disabled={busy} onClick={() => void perform(() => saveCsv(downloadText,"cad-provisional-price.csv", priceCsv(price.result, price.calculationId, csvMessages(locale))))}>{copy.exportPrice}</CadButton></div> : null}</> : <p>{copy.chooseRow}</p>}</div>;
}
