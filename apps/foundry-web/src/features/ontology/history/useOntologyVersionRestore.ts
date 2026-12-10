import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { restoreOntologyObjectTypeVersion } from "./ontologyVersionRestoreClient";

type RestoreTarget = { objectTypeId: string; versionId: string; label: string;
  resourceBinding: { resourceId?: string; resourceType?: string };
  exactBindingRequired: boolean;
};

export function useOntologyVersionRestore({
  projectId,
  branchId,
  objectTypeId,
  objectResourceId,
  objectResourceType,
  canEdit,
  onRefreshDrafts,
  onOpenReviewDraft
}: {
  projectId: string | null;
  branchId: string;
  objectTypeId?: string;
  objectResourceId?: string;
  objectResourceType?: string;
  canEdit: boolean;
  onRefreshDrafts: () => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const scope = useMemo(() => ({ projectId, branchId, objectTypeId, objectResourceId, objectResourceType, canEdit }),
    [projectId, branchId, objectTypeId, objectResourceId, objectResourceType, canEdit]);
  const inFlight = useRef<symbol | null>(null);
  const [confirmation, setConfirmation] = useState<{
    scope: typeof scope;
    target: RestoreTarget;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const current = confirmation?.scope === scope ? confirmation : null;

  useLayoutEffect(() => () => {
    // The confirmed server write can finish, but its review belongs to the former view.
    inFlight.current = null;
  }, [scope]);

  function select(target: RestoreTarget) {
    if (!canEdit || !projectId || inFlight.current) return;
    setConfirmation({ scope, target, busy: false, error: null });
  }

  function cancel() {
    if (!inFlight.current) setConfirmation(null);
  }

  async function confirm() {
    if (!canEdit || !projectId || !current || inFlight.current) return;
    const requestId = Symbol();
    inFlight.current = requestId;
    setConfirmation({ ...current, busy: true, error: null });

    const { objectTypeId: targetId, versionId, resourceBinding, exactBindingRequired } = current.target;
    let draftId: string;
    try {
      const result = await restoreOntologyObjectTypeVersion({
        projectId, branchId, objectTypeId: targetId, versionId,
        resourceBinding: exactBindingRequired ? resourceBinding : undefined
      });
      draftId = result.draft.draftId;
    } catch (error) {
      if (inFlight.current !== requestId) return;
      inFlight.current = null;
      setConfirmation({
        ...current,
        busy: false,
        error: error instanceof Error ? error.message : i18n.t("ontology.history.restoreFailed")
      });
      return;
    }

    if (inFlight.current !== requestId) {
      void onRefreshDrafts().catch(() => undefined);
      return;
    }
    inFlight.current = null;
    setConfirmation(null);
    onOpenReviewDraft(draftId);
  }

  return {
    target: current?.target ?? null,
    busy: current?.busy ?? false,
    error: current?.error ?? null,
    select,
    cancel,
    confirm
  };
}
