import type { WriteProposalRecord } from "#shared/actions";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionType } from "../../../../shared/types";
import { useVisibilityAwarePolling } from "../../../../shared/useVisibilityAwarePolling";
import {
  mapActionInitialDrafts,
  mapAvailableActions,
  type MapActionDrafts
} from "../../model/actions/mapActions";
import {
  mapApplicableGeometryActions,
  mapGeometryActionSubmission
} from "../../model/actions/mapGeometryActions";
import type { MapDrawing } from "../../model/tools/mapTools";
import {
  createMapGeometryActionProposal,
  loadMapActionProposal,
  loadMapActionTypes
} from "../services/mapActionService";
import { mapActionApplicationTerminal } from "../../model/actions/mapActions";

export function useMapGeometryActionRuntime({
  actionParameterDefaults,
  availableActionIds,
  drawing,
  onActionApplied,
  projectId
}: {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  availableActionIds?: readonly string[];
  drawing: MapDrawing | null;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  projectId?: string;
}) {
  const [actionTypes, setActionTypes] = useState<ActionType[]>([]);
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState("");
  const [drafts, setDrafts] = useState<MapActionDrafts>({});
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [proposal, setProposal] = useState<WriteProposalRecord | null>(null);
  const appliedProposalIdsRef = useRef(new Set<string>());
  const actions = useMemo(() => mapAvailableActions(
    mapApplicableGeometryActions(actionTypes, drawing, projectId),
    availableActionIds
  ), [actionTypes, availableActionIds, drawing, projectId]);
  const selectedAction = actions.find((action) => action.id === selectedActionId)
    ?? actions[0]
    ?? null;
  const selectedActionDefaults = selectedAction
    ? actionParameterDefaults?.[selectedAction.id] ?? {}
    : {};
  const selectedActionDefaultsKey = JSON.stringify(
    Object.entries(selectedActionDefaults).sort(([left], [right]) => left.localeCompare(right))
  );
  const proposalId = proposal?.proposalId;
  const proposalTerminal = proposal ? mapActionApplicationTerminal(proposal) : null;

  useEffect(() => {
    if (!projectId || !drawing) {
      setActionTypes([]);
      setRegistryError(null);
      setRegistryLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setRegistryLoading(true);
    setRegistryError(null);
    void loadMapActionTypes(projectId, controller.signal)
      .then((response) => setActionTypes(response.actionTypes))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRegistryError(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRegistryLoading(false);
      });
    return () => controller.abort();
  }, [drawing?.id, drawing?.shape, projectId]);

  useEffect(() => {
    setSelectedActionId(actions[0]?.id ?? "");
  }, [drawing?.id, drawing?.shape, actions.map((action) => action.id).join("|")]);

  useEffect(() => {
    setDrafts(mapActionInitialDrafts(selectedAction?.id, actionParameterDefaults));
    setSubmissionError(null);
    setProposal(null);
  }, [drawing?.id, selectedAction?.id, selectedActionDefaultsKey]);

  useEffect(() => {
    if (proposal && proposalTerminal === "applied" && onActionApplied) {
      if (!appliedProposalIdsRef.current.has(proposal.proposalId)) {
        appliedProposalIdsRef.current.add(proposal.proposalId);
        onActionApplied(proposal);
      }
    }
  }, [onActionApplied, proposal, proposalTerminal]);

  useVisibilityAwarePolling({
    enabled: Boolean(proposalId && projectId && proposalTerminal === null),
    intervalMs: 2_000,
    leading: false,
    requestKey: proposalId,
    poll: async (signal) => {
      if (!proposalId || !projectId) return;
      const response = await loadMapActionProposal(proposalId, projectId, signal);
      if (!signal.aborted) setProposal(response.proposal);
    }
  });

  async function submitProposal(): Promise<void> {
    if (!selectedAction || !drawing) return;
    const prepared = mapGeometryActionSubmission(selectedAction, drawing, drafts);
    if (!prepared.submission) {
      setSubmissionError(prepared.missingParameterId ?? "required_parameter_missing");
      return;
    }
    setSubmitting(true);
    setSubmissionError(null);
    try {
      const response = await createMapGeometryActionProposal(
        selectedAction,
        drawing,
        prepared.submission
      );
      setProposal(response.proposal);
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  }

  return {
    actions,
    drafts,
    proposal,
    registryError,
    registryLoading,
    selectedAction,
    selectedActionId: selectedAction?.id ?? "",
    submissionError,
    submitting,
    onDraftChange: (parameterId: string, value: string) => {
      setDrafts((current) => ({ ...current, [parameterId]: value }));
      setSubmissionError(null);
    },
    onSelectAction: setSelectedActionId,
    onSubmitProposal: submitProposal
  };
}
