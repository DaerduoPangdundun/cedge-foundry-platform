import type {
  ActionTypePreflightResponse,
  WriteProposalRecord
} from "#shared/actions";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionType } from "../../../../shared/types";
import { useVisibilityAwarePolling } from "../../../../shared/useVisibilityAwarePolling";
import {
  mapActionSubmission,
  mapActionInitialDrafts,
  mapActionApplicationTerminal,
  mapAvailableActions,
  mapApplicableActions,
  type MapActionDrafts
} from "../../model/actions/mapActions";
import type { MapSelection } from "../../model/shared/mapTypes";
import {
  createMapActionProposal,
  loadMapActionProposal,
  loadMapActionPreflight,
  loadMapActionTypes
} from "../services/mapActionService";

export type MapActionPreflightState =
  | { status: "idle"; response?: undefined; error?: undefined }
  | { status: "loading"; response?: undefined; error?: undefined }
  | { status: "ready"; response: ActionTypePreflightResponse; error?: undefined }
  | { status: "error"; response?: undefined; error: string };

export function useMapActionRuntime({
  actionParameterDefaults,
  availableActionIds,
  onActionApplied,
  projectId,
  selection
}: {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  availableActionIds?: readonly string[];
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  projectId?: string;
  selection: MapSelection | null;
}) {
  const [actionTypes, setActionTypes] = useState<ActionType[]>([]);
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState("");
  const [preflight, setPreflight] = useState<MapActionPreflightState>({ status: "idle" });
  const [drafts, setDrafts] = useState<MapActionDrafts>({});
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [proposal, setProposal] = useState<WriteProposalRecord | null>(null);
  const appliedProposalIdsRef = useRef(new Set<string>());
  const applicableActions = useMemo(() => {
    return mapAvailableActions(
      mapApplicableActions(actionTypes, selection, projectId),
      availableActionIds
    );
  }, [actionTypes, availableActionIds, projectId, selection]);
  const selectedAction = applicableActions.find((action) => action.id === selectedActionId)
    ?? applicableActions[0]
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
    if (!projectId || !selection) {
      setActionTypes([]);
      setRegistryError(null);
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
  }, [projectId, selection?.objectId, selection?.objectTypeId]);

  useEffect(() => {
    setSelectedActionId(applicableActions[0]?.id ?? "");
  }, [selection?.objectId, selection?.objectTypeId, applicableActions.map((action) => action.id).join("|")]);

  useEffect(() => {
    setDrafts(mapActionInitialDrafts(selectedAction?.id, actionParameterDefaults));
    setSubmissionError(null);
    setProposal(null);
    if (!selectedAction || !selection) {
      setPreflight({ status: "idle" });
      return undefined;
    }
    const controller = new AbortController();
    setPreflight({ status: "loading" });
    void loadMapActionPreflight(selectedAction, selection, controller.signal)
      .then((response) => setPreflight({ status: "ready", response }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setPreflight({
            status: "error",
            error: error instanceof Error ? error.message : String(error)
          });
        }
      });
    return () => controller.abort();
  }, [
    selectedAction?.id,
    selectedActionDefaultsKey,
    selection?.objectId,
    selection?.objectTypeId
  ]);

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
    if (!selectedAction || !selection || preflight.status !== "ready") return;
    const prepared = mapActionSubmission(selectedAction, preflight.response, drafts);
    if (!prepared.submission) {
      setSubmissionError(prepared.missingParameterId ?? "required_parameter_missing");
      return;
    }
    setSubmitting(true);
    setSubmissionError(null);
    try {
      const response = await createMapActionProposal(
        selectedAction,
        selection,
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
    actions: applicableActions,
    drafts,
    preflight,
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
