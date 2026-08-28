import type {
  WriteExecutionOutboxListResponse,
  WriteExecutionOutboxRecord,
  WriteProposalListResponse,
  WriteProposalRecord
} from "#shared/actions";
import { useEffect, useState } from "react";
import { apiGet } from "../../../shared/api";

export interface ActionTypeActivityReference {
  id: string;
  projectBinding?: { projectId?: string };
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export type ActionTypeActivityState =
  | { status: "loading" }
  | { status: "ready"; proposals: WriteProposalRecord[]; outboxes: WriteExecutionOutboxRecord[] }
  | { status: "unavailable" }
  | { status: "error"; message: string };

export function useActionTypeActivity(actionType: ActionTypeActivityReference) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<ActionTypeActivityState>({ status: "loading" });
  useEffect(() => {
    const projectId = actionType.projectId ?? actionType.projectBinding?.projectId;
    if (!projectId) {
      setState({ status: "unavailable" });
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ projectId, limit: "100" });
    if (actionType.resourceId) query.set("resourceId", actionType.resourceId);
    if (actionType.resourceType) query.set("resourceType", actionType.resourceType);
    setState({ status: "loading" });
    void Promise.all([
      apiGet<WriteProposalListResponse>(`/api/proposals?${query.toString()}`, {
        signal: controller.signal
      }),
      apiGet<WriteExecutionOutboxListResponse>(`/api/proposals/execution-outbox?${query.toString()}`, {
        signal: controller.signal
      })
    ])
      .then(([response, outboxResponse]) => setState({
        status: "ready",
        proposals: response.proposals.filter((proposal) => proposal.actionTypeId === actionType.id),
        outboxes: outboxResponse.outbox.filter((outbox) => outbox.actionTypeId === actionType.id)
      }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error)
        });
      });
    return () => controller.abort();
  }, [
    actionType.id,
    actionType.projectBinding?.projectId,
    actionType.projectId,
    actionType.resourceId,
    actionType.resourceType,
    revision
  ]);
  return { state, refresh: () => setRevision((value) => value + 1) };
}

export function actionTypeActivityOutbox(
  state: ActionTypeActivityState,
  proposalId: string
): WriteExecutionOutboxRecord | undefined {
  return state.status === "ready"
    ? state.outboxes.find((candidate) => candidate.proposalId === proposalId)
    : undefined;
}
