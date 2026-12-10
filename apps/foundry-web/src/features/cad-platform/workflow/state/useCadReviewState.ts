import { useRef, useState } from "react";
import { type CadCandidate, type CadCostResult } from "../domain/types";

/** Owns review state; effectful workflow services consume its explicit fields. */
export function useCadReviewState() {
  const [reviewRows,setReviewRows]=useState<Record<string,CadCandidate[]>>({});
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState(0);
  const reviewEpochs=useRef(new Map<string,number>());
  const [sourceEvidence, setSourceEvidence] = useState<CadCostResult | null>(null);
  const [sourceRecords, setSourceRecords] = useState<Record<string, unknown>[]>([]);
  const pendingResultFocus = useRef<{runId: string; handle?: string; candidate?: CadCandidate} | null>(null);
  return { reviewRows, setReviewRows, selectedCandidateId, setSelectedCandidateId, selectedEvidenceIndex, setSelectedEvidenceIndex, reviewEpochs, sourceEvidence, setSourceEvidence, sourceRecords, setSourceRecords, pendingResultFocus };
}
