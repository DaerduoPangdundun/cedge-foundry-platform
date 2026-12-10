import { type CadCandidate, type CadCostResult, type CadPriceReceipt, type CandidateReview, type PriceCalculationResult, type SessionCalculatedPrice, type SessionPriceCache, type SessionPriceDraft } from "./types";
import { record, sourceDecimal, text, unwrapToolResponse } from "./value";

export function priceSourceKey(candidate: CadCandidate, sourceSha256: string): string {
  return JSON.stringify([sourceSha256, candidate.id, candidate.quantity, candidate.sourceQuantity, candidate.unit, candidate.scope, candidate.handles,candidate.sourceFingerprint??null,candidate.quantityEligible??null,candidate.quantityBasis??null]);
}

export function rememberSessionPrice(cache: SessionPriceCache, runId: string, candidate: CadCandidate, review: CandidateReview,
  sourceSha256: string, draft: SessionPriceDraft, calculation: SessionCalculatedPrice["calculation"]): SessionPriceCache {
  if (!runId || !review.checked || !calculation.calculationId) throw new Error("A completed source-reviewed calculation is required.");
  return {...cache, [runId]: {...cache[runId], [candidate.id]: {
    sourceKey: priceSourceKey(candidate, sourceSha256), review: {...review}, draft: {...draft}, calculation
  }}};
}

export function restoreSessionPrice(cache: SessionPriceCache, runId: string, candidate: CadCandidate, review: CandidateReview | undefined,
  sourceSha256: string, currentDraft?: SessionPriceDraft): SessionCalculatedPrice | null {
  const saved = cache[runId]?.[candidate.id];
  return saved && saved.sourceKey === priceSourceKey(candidate, sourceSha256) && Boolean(review?.checked)
    && saved.review.checked === review?.checked && saved.review.note === review?.note
    && (!currentDraft || saved.draft.unitPrice === currentDraft.unitPrice && saved.draft.currency === currentDraft.currency && saved.draft.priceMode === currentDraft.priceMode) ? saved : null;
}

export function invalidateSessionPrice(cache: SessionPriceCache, runId: string, candidateId: string): SessionPriceCache {
  if (!cache[runId]?.[candidateId]) return cache;
  const {[candidateId]: removed, ...remaining} = cache[runId]!;
  return {...cache, [runId]: remaining};
}

export function priceReceipt(runId:string,candidate:CadCandidate,review:CandidateReview,sourceSha256:string,draft:SessionPriceDraft,resultId:string,resultSha256:string,savedAt:string):CadPriceReceipt {
  candidatePricingInput(candidate,review,draft.unitPrice,draft.currency,draft.priceMode,sourceSha256);
  if(!runId||!resultId||!/^[a-f0-9]{64}$/u.test(resultSha256))throw new Error("A sealed price result is required.");
  return {runId,candidateId:candidate.id,sourceKey:priceSourceKey(candidate,sourceSha256),review:{...review},draft:{...draft},resultId,resultSha256,savedAt};
}

export function readPriceReceipts(value:unknown):CadPriceReceipt[]{const state=record(value);if(!Object.keys(state).length)return[];
  if(state.kind!=="cad-price-receipts.v1"||!Array.isArray(state.items)||state.items.length>24)throw new Error("Invalid saved price references.");
  return state.items.map(value=>{const item=record(value),review=record(item.review),draft=record(item.draft);
    if(!text(item.runId)||!text(item.candidateId)||!text(item.resultId)||text(item.sourceKey).length>8192||!text(item.sourceKey)||!/^[a-f0-9]{64}$/u.test(text(item.resultSha256))||review.checked!==true||typeof review.note!=="string"||text(review.note).length>4000||!/^[0-9]+(?:\.[0-9]+)?$/u.test(text(draft.unitPrice))||!["HKD","CNY","USD","EUR"].includes(text(draft.currency))||!["provided","fictional_demo"].includes(text(draft.priceMode))||!Number.isFinite(Date.parse(text(item.savedAt))))throw new Error("Invalid saved price reference.");return item as CadPriceReceipt;
  });
}

export function priceReceiptsValue(items:CadPriceReceipt[]){return {kind:"cad-price-receipts.v1",items:readPriceReceipts({kind:"cad-price-receipts.v1",items})};}

export function matchingPriceReceipt(receipts:CadPriceReceipt[],runId:string,candidate:CadCandidate,review:CandidateReview|undefined,sourceSha256:string,draft?:SessionPriceDraft):CadPriceReceipt|null {
  return receipts.find(item=>item.runId===runId&&item.candidateId===candidate.id&&item.sourceKey===priceSourceKey(candidate,sourceSha256)&&review?.checked===true&&item.review.checked===true&&review.note===item.review.note&&(!draft||["unitPrice","currency","priceMode"].every(key=>draft[key as keyof SessionPriceDraft]===item.draft[key as keyof SessionPriceDraft])))??null;
}

export function restorePriceReceipt(receipt:CadPriceReceipt,value:unknown,candidate:CadCandidate):SessionCalculatedPrice["calculation"] {
  const opened=record(value);if(opened.resultId!==receipt.resultId||opened.sha256!==receipt.resultSha256)throw new Error("Saved price seal changed.");
  const calculation=readPriceCalculation(unwrapToolResponse(opened)),line=calculation.result.lines[0];
  const decimalKey=(value:string)=>{const plain=sourceDecimal(value);if(plain===null)return null;const [integer,fraction=""]=plain.split(".");return `${integer!.replace(/^0+(?=\d)/u,"")}.${fraction.replace(/0+$/u,"")}`;};
  if(calculation.result.lines.length!==1||!line||line.id!==candidate.id||candidate.quantity===null||decimalKey(candidate.quantity)===null||decimalKey(receipt.draft.unitPrice)===null||decimalKey(line.quantity)!==decimalKey(candidate.quantity)||line.unit!==candidate.unit||decimalKey(line.unitPrice)!==decimalKey(receipt.draft.unitPrice)||calculation.result.currency!==receipt.draft.currency||calculation.result.priceMode!==receipt.draft.priceMode)throw new Error("Saved price no longer matches its source and price basis.");return calculation;
}

export function readPriceCalculation(value: CadCostResult): {result: PriceCalculationResult; calculationId: string} {
  const payload = value.result, result = record(payload.result), calculationId = text(payload.calculationId);
  if (!calculationId || !text(result.currency) || !["provided", "fictional_demo"].includes(text(result.priceMode))
    || !text(result.total) || !Array.isArray(result.lines) || !result.lines.length
    || result.lines.some(value => {
      const line = record(value);
      return !["id", "name", "quantity", "unit", "unitPrice", "amount"].every(key => text(line[key]) !== "");
    })) throw new Error("The price tool did not return a complete calculation and its calculation ID.");
  return {result: result as PriceCalculationResult, calculationId};
}

export function candidatePricingInput(candidate: CadCandidate, review: CandidateReview | undefined,
  unitPrice: string, currency: string, priceMode: string, sourceSha256: string) {
  if (!review?.checked || !candidate.quantity || !candidate.unit || !sourceSha256 || candidate.quantityEligible===false
    || !/^\d+(?:\.\d+)?$/u.test(unitPrice) || !["CNY", "HKD", "USD", "EUR"].includes(currency)
    || !["provided", "fictional_demo"].includes(priceMode)) throw new Error("Review the source quantity and supply a price for its exact unit before calculating.");
  return {
    currency, priceMode,
    // One selected source group per calculation: parent/nested and cross-family scopes are non-additive.
    lines: [{id: candidate.id, name: candidate.label, specification: candidate.specification,
      quantity: candidate.quantity, unit: candidate.unit, pricingUnit: candidate.unit, unitPrice,
      sourceNote: `${candidate.reviewMarkId?`Manual review measurement (${candidate.quantityBasis}); mark ${candidate.reviewMarkId}`:"Candidate only"}; source SHA-256 ${sourceSha256}; ${candidate.scope}; ${candidate.handles.slice(0, 32).join(" ")}; local review: ${review.note}`.slice(0, 4096)}]
  };
}
