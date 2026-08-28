import { Alert, Button, Callout, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, InputGroup, Spinner } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  OntologyCleanupResponse,
  OntologyCleanupSettings
} from "#shared/ontology";
import type {
  FoundryConfigDraftResponse,
  FoundryConfigObjectTypesDeletePreflightResponse
} from "#shared/foundry-config";
import type {
  ObjectType,
  OntologyCatalogHealthIssue,
  OntologyManagerView,
  OntologyRegistryResponse
} from "../../../shared/types";
import { ApiError, apiGet, apiPost, apiPut } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { objectTypeDraftPayload } from "../../../shared/foundry-model";
import {
  DEFAULT_CLEANUP_SETTINGS,
  objectLabel,
  type CleanupAction,
  type CleanupCandidate,
  type CleanupSettings
} from "./OntologyCleanupModel";
import { OntologyCleanupFlagSettings } from "./OntologyCleanupFlagSettings";
import { OntologyCleanupQueue } from "./OntologyCleanupQueue";
import { cleanupLoadErrorMessage } from "./OntologyCleanupErrors";
import "./OntologyCleanup.css";

export function OntologyCleanup({
  canEdit,
  branchId,
  objectTypes,
  projectId,
  settingsMode,
  onOpenReviewDraft,
  onRefresh,
  onViewChange
}: {
  canEdit: boolean;
  data: OntologyRegistryResponse;
  healthIssues: OntologyCatalogHealthIssue[];
  objectTypes: ObjectType[];
  branchId: string;
  projectId: string | null;
  settingsMode: boolean;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void;
  onViewChange: (view: OntologyManagerView) => void;
}) {
  const i18n = useI18n();
  const [response, setResponse] = useState<OntologyCleanupResponse | null>(null);
  const [settings, setSettings] = useState<CleanupSettings>(DEFAULT_CLEANUP_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [deletePreflight, setDeletePreflight] = useState<FoundryConfigObjectTypesDeletePreflightResponse | null>(null);
  const [deleteCandidates, setDeleteCandidates] = useState<CleanupCandidate[]>([]);
  const [deprecationCandidates, setDeprecationCandidates] = useState<CleanupCandidate[]>([]);
  const [deprecationReason, setDeprecationReason] = useState("");
  const [deprecationDeadline, setDeprecationDeadline] = useState("");
  const [replacementObjectTypeId, setReplacementObjectTypeId] = useState("");

  const load = useCallback(async () => {
    if (!canEdit || !projectId) return;
    setLoading(true);
    setError(null);
    setErrorRetryable(false);
    setResponse(null);
    try {
      const next = await apiGet<OntologyCleanupResponse>(
        `/api/ontology/cleanup?projectId=${encodeURIComponent(projectId)}`
      );
      setResponse(next);
      setSettings(next.settings);
    } catch (loadError) {
      setError(cleanupLoadErrorMessage(loadError, i18n));
      setErrorRetryable(true);
    } finally {
      setLoading(false);
    }
  }, [i18n, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const objectTypeById = useMemo(
    () => new Map(objectTypes.map((objectType) => [objectType.id, objectType])),
    [objectTypes]
  );
  const candidates = useMemo<CleanupCandidate[]>(() => {
    if (!response) return [];
    return response.candidates.flatMap((candidate) => {
      const objectType = objectTypeById.get(candidate.objectTypeId);
      return objectType ? [{ ...candidate, objectType }] : [];
    });
  }, [objectTypeById, response]);

  const saveSettings = async (next: OntologyCleanupSettings) => {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      await apiPut(`/api/ontology/cleanup?projectId=${encodeURIComponent(projectId)}`, {
        projectId,
        settings: next
      });
      setSettings(next);
      await load();
      onViewChange("cleanup");
    } catch (saveError) {
      setError(errorMessage(saveError, i18n.t("cleanup.requestFailed")));
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: CleanupAction, selected: CleanupCandidate[]) => {
    if (!canEdit || !projectId || !selected.length) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      if (action === "snoozed") {
        await apiPost(`/api/ontology/cleanup/snooze?projectId=${encodeURIComponent(projectId)}`, {
          projectId,
          objectTypeIds: selected.map((candidate) => candidate.objectType.id),
          until: new Date(Date.now() + 30 * 86_400_000).toISOString()
        });
        await load();
        return;
      }
      if (action === "deprecated") {
        setDeprecationCandidates(selected);
        setDeprecationReason("");
        setDeprecationDeadline("");
        setReplacementObjectTypeId("");
        return;
      }
      const preflight = await apiPost<FoundryConfigObjectTypesDeletePreflightResponse>(
        "/api/foundry-config/drafts/object-types/delete/preflight",
        {
          projectId,
          branchId,
          objectTypeIds: selected.map((candidate) => candidate.objectType.id)
        }
      );
      setDeleteCandidates(selected);
      setDeletePreflight(preflight);
    } catch (actionError) {
      setError(errorMessage(actionError, i18n.t("cleanup.requestFailed")));
    } finally {
      setBusy(false);
    }
  };

  const createDeprecationProposal = async () => {
    if (!canEdit || !projectId || !deprecationCandidates.length || !deprecationReason.trim() || !deprecationDeadline) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      const deadline = `${deprecationDeadline}T23:59:59.999Z`;
      const created = await Promise.all(deprecationCandidates.map((candidate) => apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/object-types",
        {
          projectId,
          branchId,
          title: i18n.t("cleanup.proposal.deprecateTitle", { id: candidate.objectType.id }),
          notes: [i18n.t("cleanup.proposal.deprecateNote")],
          objectType: {
            ...objectTypeDraftPayload(candidate.objectType),
            developmentStatus: "deprecated",
            deprecation: {
              reason: deprecationReason.trim(),
              deadline,
              ...(deprecationCandidates.length === 1 && replacementObjectTypeId
                ? { replacementObjectTypeId }
                : {})
            }
          }
        }
      )));
      await apiPost(`/api/ontology/cleanup/actions?projectId=${encodeURIComponent(projectId)}`, {
        projectId,
        objectTypeIds: deprecationCandidates.map((candidate) => candidate.objectType.id),
        action: "deprecated"
      });
      setDeprecationCandidates([]);
      setDeprecationReason("");
      setDeprecationDeadline("");
      setReplacementObjectTypeId("");
      onRefresh();
      const draftId = created[0]?.draft.draftId;
      if (draftId) onOpenReviewDraft(draftId);
      await load();
    } catch (deprecationError) {
      setError(errorMessage(deprecationError, i18n.t("cleanup.requestFailed")));
    } finally {
      setBusy(false);
    }
  };

  const createDeleteProposal = async () => {
    if (!canEdit || !projectId || !deletePreflight?.canCreateDraft || !deleteCandidates.length) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      const objectTypeIds = deleteCandidates.map((candidate) => candidate.objectType.id);
      const created = await apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/object-types/delete",
        {
          projectId,
          branchId,
          objectTypeIds,
          title: i18n.t("cleanup.proposal.deleteTitle", { count: i18n.number(objectTypeIds.length) }),
          notes: [i18n.t("cleanup.proposal.deleteNote")]
        }
      );
      await apiPost(`/api/ontology/cleanup/actions?projectId=${encodeURIComponent(projectId)}`, {
        projectId,
        objectTypeIds,
        action: "deleted"
      });
      setDeletePreflight(null);
      setDeleteCandidates([]);
      onRefresh();
      onOpenReviewDraft(created.draft.draftId);
      await load();
    } catch (deleteError) {
      setError(errorMessage(deleteError, i18n.t("cleanup.requestFailed")));
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) {
    return <Callout intent="warning">{i18n.t("cleanup.projectRequired")}</Callout>;
  }

  if (!response && loading && !error) {
    return <div className="ontology-cleanup"><Spinner size={24} /></div>;
  }

  const errorCallout = error ? (
    <Callout intent="danger" title={i18n.t("cleanup.loadErrorTitle")}>
      <p>{error}</p>
      {errorRetryable ? (
        <Button
          icon="refresh"
          loading={loading}
          small
          text={i18n.t("cleanup.retry")}
          onClick={() => void load()}
        />
      ) : null}
    </Callout>
  ) : null;

  if (settingsMode) {
    return (
      <>
        {errorCallout}
        <OntologyCleanupFlagSettings
          canEdit={canEdit}
          busy={busy}
          settings={settings}
          onCancel={() => onViewChange("cleanup")}
          onSave={(next) => void saveSettings(next)}
        />
      </>
    );
  }

  return (
    <>
      {errorCallout}
      <OntologyCleanupQueue
        canEdit={canEdit}
        busy={busy}
        candidates={candidates}
        objectTypes={objectTypes}
        usageCoverage={response?.usageCoverage}
        onAction={runAction}
        onOpenSettings={() => onViewChange("cleanupFlags")}
      />
      <Dialog
        className="ontology-cleanup-deprecation-dialog"
        isOpen={deprecationCandidates.length > 0}
        title={i18n.t("cleanup.deprecationDialogTitle", { count: i18n.number(deprecationCandidates.length) })}
        onClose={() => {
          if (!busy) setDeprecationCandidates([]);
        }}
      >
        <DialogBody>
          <p>{i18n.t("cleanup.deprecationDialogDescription")}</p>
          <FormGroup label={i18n.t("detail.deprecationReason")} labelFor="cleanup-deprecation-reason">
            <InputGroup
              disabled={busy}
              fill
              id="cleanup-deprecation-reason"
              value={deprecationReason}
              onChange={(event) => setDeprecationReason(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("detail.deprecationDeadline")} labelFor="cleanup-deprecation-deadline">
            <InputGroup
              disabled={busy}
              fill
              id="cleanup-deprecation-deadline"
              type="date"
              value={deprecationDeadline}
              onChange={(event) => setDeprecationDeadline(event.currentTarget.value)}
            />
          </FormGroup>
          {deprecationCandidates.length === 1 ? (
            <FormGroup label={i18n.t("detail.deprecationReplacement")} labelFor="cleanup-deprecation-replacement">
              <HTMLSelect
                disabled={busy}
                fill
                id="cleanup-deprecation-replacement"
                value={replacementObjectTypeId}
                onChange={(event) => setReplacementObjectTypeId(event.currentTarget.value)}
              >
                <option value="">{i18n.t("common.none")}</option>
                {objectTypes
                  .filter((objectType) => objectType.id !== deprecationCandidates[0]?.objectType.id)
                  .map((objectType) => <option key={objectType.id} value={objectType.id}>{objectLabel(objectType)}</option>)}
              </HTMLSelect>
            </FormGroup>
          ) : null}
        </DialogBody>
        <DialogFooter actions={(
          <>
            <Button disabled={busy} onClick={() => setDeprecationCandidates([])}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={busy || !deprecationReason.trim() || !deprecationDeadline}
              intent="warning"
              loading={busy}
              onClick={() => void createDeprecationProposal()}
            >
              {i18n.t("cleanup.createDeprecationProposal")}
            </Button>
          </>
        )} />
      </Dialog>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("cleanup.createDeletionProposal")}
        canEscapeKeyCancel={!busy}
        canOutsideClickCancel={!busy}
        intent="danger"
        isOpen={canEdit && deletePreflight !== null}
        loading={busy}
        onCancel={() => {
          if (!busy) {
            setDeletePreflight(null);
            setDeleteCandidates([]);
          }
        }}
        onConfirm={() => void createDeleteProposal()}
      >
        {deletePreflight?.canCreateDraft ? (
          <p>
            {i18n.t("cleanup.deletionPreflightPassed", {
              objectTypes: i18n.number(deletePreflight.deletionImpact.objectTypeCount),
              links: i18n.number(deletePreflight.deletionImpact.linkTypeCount),
              queryPatterns: i18n.number(deletePreflight.deletionImpact.queryPatternCount)
            })}
          </p>
        ) : (
          <Callout intent="danger">
            {i18n.t("cleanup.deletionPreflightBlocked")}
          </Callout>
        )}
      </Alert>
    </>
  );
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}
