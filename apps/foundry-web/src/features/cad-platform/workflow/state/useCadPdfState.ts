import { type PdfWorkspaceComparisonPreview } from '../pdf/domain/pdfComparison';
import type { OcrReceipt } from "../domain/ocr";
import { useRef, useState } from "react";

/** Owns pdf state; effectful workflow services consume its explicit fields. */
export function useCadPdfState() {
  const [ocrReceipts,setOcrReceipts]=useState<OcrReceipt[]>([]);
  const [comparisonValue,setComparisonValue]=useState<PdfWorkspaceComparisonPreview|null>(null);
  const [pdfComparisonNonce,setComparisonNonce]=useState(0);
  const comparisonKey=useRef('null');
  function setPdfComparisonPreview(value:PdfWorkspaceComparisonPreview|null){const key=JSON.stringify(value);if(comparisonKey.current===key)return;comparisonKey.current=key;setComparisonValue(value);setComparisonNonce(n=>n+1);}
  return { ocrReceipts, setOcrReceipts, comparisonValue, pdfComparisonNonce, setPdfComparisonPreview };
}
