import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { type AnalysisRun } from "../domain/workspace";
import { candidatePricingInput, invalidateSessionPrice, matchingPriceReceipt, priceReceipt, priceReceiptsValue, readPriceCalculation, readPriceReceipts, rememberSessionPrice, restorePriceReceipt, restoreSessionPrice } from "../domain/pricing";
import { record, text, unwrapToolResponse } from "../domain/value";
import { type CadCandidate } from "../domain/types";

import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadSettings } from './useCadSettings';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "bindings" | "priceRestoreEpoch" | "setPriceRestoreFailed" | "sessionPricesRef" | "runSourceSha" | "setUnitPrice" | "setCurrency" | "setPriceMode" | "setPrice" | "stateValues" | "setPriceRestoring" | "setSessionPrices" | "currentRunId" | "selectedCandidateId" | "candidate" | "run" | "perform" | "unitPrice" | "currency" | "priceMode" | "sourceSha256"> & Pick<ReturnType<typeof useCadSettings>, "saveSettings">;

export function useCadPricing(input: Input) {
  const {openApplicationResult,runTool}=useCadNativeSdk();

  const { bindings, priceRestoreEpoch, setPriceRestoreFailed, sessionPricesRef, runSourceSha, setUnitPrice, setCurrency, setPriceMode, setPrice, stateValues, setPriceRestoring, setSessionPrices, currentRunId, selectedCandidateId, candidate, run, perform, unitPrice, currency, priceMode, sourceSha256, saveSettings } = input;
  async function restorePriceFor(item: AnalysisRun, selected: CadCandidate | undefined) {
    const epoch=++priceRestoreEpoch.current;setPriceRestoreFailed(false);
    if(!bindings.current.tools.includes("agent.calculate_price")){setPrice(null);setPriceRestoring(false);setUnitPrice("");setSessionPrices({});return;}
    const saved = selected ? restoreSessionPrice(sessionPricesRef.current, item.id, selected, item.reviews[selected.id], runSourceSha(item)) : null;
    setUnitPrice(saved?.draft.unitPrice ?? ""); setCurrency(saved?.draft.currency ?? "HKD"); setPriceMode(saved?.draft.priceMode ?? "provided");
    setPrice(saved?.calculation ?? null);
    if(saved||!selected)return;
    const receipt=matchingPriceReceipt(readPriceReceipts(stateValues.current.get("cad-price-receipts")),item.id,selected,item.reviews[selected.id],runSourceSha(item));if(!receipt)return;
    setUnitPrice(receipt.draft.unitPrice);setCurrency(receipt.draft.currency);setPriceMode(receipt.draft.priceMode);setPriceRestoring(true);
    try{const opened=await openApplicationResult({resultId:receipt.resultId,sha256:receipt.resultSha256}),calculation=restorePriceReceipt(receipt,opened,selected);if(priceRestoreEpoch.current===epoch){setPrice(calculation);setSessionPrices(previous=>rememberSessionPrice(previous,item.id,selected,receipt.review,runSourceSha(item),receipt.draft,calculation));}}
    catch{if(priceRestoreEpoch.current===epoch){setPrice(null);setPriceRestoreFailed(true);}}finally{if(priceRestoreEpoch.current===epoch)setPriceRestoring(false);}
  }

  function invalidatePriceFor(item: AnalysisRun, candidateId: string) {
    ++priceRestoreEpoch.current;setPriceRestoring(false);setPriceRestoreFailed(false);
    setSessionPrices(previous => invalidateSessionPrice(previous, item.id, candidateId));
    if (item.id === currentRunId && candidateId === selectedCandidateId) setPrice(null);
  }

  async function calculatePrice() {
    if (!bindings.current.tools.includes("agent.calculate_price") || !candidate || !run) return;
    await perform(async () => {
      const review = run.reviews[candidate.id], note = [review?.note, run.draft.reviewNote].filter(Boolean).join("; ");
      const input = candidatePricingInput(candidate, review ? {...review, note} : undefined, unitPrice, currency, priceMode, sourceSha256);
      const sealed=record(await runTool("agent.calculate_price", input)),response = unwrapToolResponse(sealed);
      const calculation = readPriceCalculation(response);
      const receipt=priceReceipt(run.id,candidate,review!,sourceSha256,{unitPrice,currency,priceMode},response.resultId,text(sealed.sha256),new Date().toISOString());
      restorePriceReceipt(receipt,sealed,candidate);
      await saveSettings("cad-price-receipts",value=>priceReceiptsValue([receipt,...readPriceReceipts(value).filter(old=>old.runId!==run.id||old.candidateId!==candidate.id)].slice(0,24)));
      setSessionPrices(previous => rememberSessionPrice(previous, run.id, candidate, review!, sourceSha256, {unitPrice, currency, priceMode}, calculation));
      setPrice(calculation);
    });
  }
  return { restorePriceFor, invalidatePriceFor, calculatePrice };
}
