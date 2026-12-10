import { useCadLocaleState } from "../state/useCadLocaleState";
import { useCadGeoreferenceState } from "../state/useCadGeoreferenceState";
import { useCadPlanningState } from "../state/useCadPlanningState";
import { useCadResourcesState } from "../state/useCadResourcesState";
import { useCadSettingsState } from "../state/useCadSettingsState";
import { useCadPricingState } from "../state/useCadPricingState";
import { useCadHistoryState } from "../state/useCadHistoryState";
import { useCadReviewState } from "../state/useCadReviewState";
import { useCadSharingState } from "../state/useCadSharingState";
import { useCadPresentationState } from "../state/useCadPresentationState";
import { useCadExecutionState } from "../state/useCadExecutionState";
import { useCadPdfState } from "../state/useCadPdfState";
import { cadWorkspaceSelectors, runSourceSha } from "../state/cadWorkspaceSelectors";

/** Composes state owners while preserving the workflow's public controller contract. */
export function useCadWorkspaceState() {
  const locale = useCadLocaleState();
  const georeference = useCadGeoreferenceState();
  const planning = useCadPlanningState();
  const resources = useCadResourcesState();
  const settings = useCadSettingsState();
  const pricing = useCadPricingState();
  const history = useCadHistoryState();
  const review = useCadReviewState();
  const sharing = useCadSharingState();
  const presentation = useCadPresentationState();
  const execution = useCadExecutionState();
  const pdf = useCadPdfState();
  const { comparisonValue, ...pdfState } = pdf;
  const state = { ...locale, ...georeference, ...planning, ...resources, ...settings, ...pricing, ...history, ...review, ...sharing, ...presentation, ...execution, ...pdfState };
  const derived = cadWorkspaceSelectors({ ...state, comparisonValue });

  function resetSelection() {
    pricing.setPrice(null);
    pricing.setUnitPrice("");
    review.setSourceEvidence(null);
    review.setSourceRecords([]);
    execution.setError("");
  }

  return { ...state, ...derived, resetSelection, runSourceSha };
}
