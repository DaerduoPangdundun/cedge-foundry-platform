import { Alert, Button, Callout, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, InputGroup, Spinner } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ontologyObjectTypeReference, ontologyScopedResourceKey, type OntologyCleanupResponse, type OntologyCleanupSettings } from "#shared/ontology";
import type {
  FoundryConfigDraftResponse,
  FoundryConfigOntologyResourcesDeletePreflightResponse
} from "#shared/foundry-config";
import type {
  ObjectType,
  OntologyManagerView
} from "../../../shared/types";
import { ApiError, apiGet, apiPost, apiPut } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { objectTypeDraftPayload } from "../../../shared/foundry-model";
import { objectTypeDeleteBinding, projectBindingFromUnknown } from "../../../shared/project-binding-model";
import { withProjectIdQuery } from "../../../shared/project-query";
import {
  DEFAULT_CLEANUP_SETTINGS,
  cleanupQueueCandidates,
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
  objectTypes: catalogObjectTypes,
  projectId,
  settingsMode,
  onOpenReviewDraft,
  onRefresh,
  onViewChange
}: {
  canEdit: boolean;
  objectTypes: ObjectType[];
  branchId: string;
  projectId: string | null;
  settingsMode: boolean;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void;
  onViewChange: (view: OntologyManagerView) => void;
}) {
  const i18n = useI18n();
  const dialogAnchor = useRef<HTMLSpanElement>(null);
  const scopeController = useRef<AbortController | null>(null);
  const [response, setResponse] = useState<OntologyCleanupResponse | null>(null);
  const [settings, setSettings] = useState<CleanupSettings>(DEFAULT_CLEANUP_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [deletePreflight, setDeletePreflight] = useState<FoundryConfigOntologyResourcesDeletePreflightResponse | null>(null);
  const [deleteCandidates, setDeleteCandidates] = useState<CleanupCandidate[]>([]);
  const [deprecationCandidates, setDeprecationCandidates] = useState<CleanupCandidate[]>([]);
  const [deprecationReason, setDeprecationReason] = useState("");
  const [deprecationDeadline, setDeprecationDeadline] = useState("");
  const [replacementObjectTypeId, setReplacementObjectTypeId] = useState("");

  const queueQuery = useCallback(
    (path: string) => withProjectIdQuery(path, projectId, branchId === "main" ? undefined : branchId),
    [projectId, branchId]
  );
  const load = useCallback(async (signal: AbortSignal) => {
    if (!projectId || signal.aborted) return false;
    setLoading(true);
    setError(null);
    setErrorRetryable(false);
    setResponse(null);
    try {
      const next = await apiGet<OntologyCleanupResponse>(
        queueQuery("/api/ontology/cleanup"),
        { signal }
      );
      if (signal.aborted) return false;
      if (next.projectId !== projectId || ((next.branchId ?? "main") !== branchId && next.branchReference !== branchId)) {
        setError(i18n.t("cleanup.branchQueueUnavailable"));
        setErrorRetryable(true);
        return false;
      }
      setResponse(next);
      setSettings(next.settings);
      return true;
    } catch (loadError) {
      if (signal.aborted) return false;
      setError(cleanupLoadErrorMessage(loadError, i18n));
      setErrorRetryable(true);
      return false;
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [branchId, i18n, projectId, queueQuery]);

  useEffect(() => {
    const controller = new AbortController();
    scopeController.current = controller;
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const objectTypes = response?.objectTypes ?? catalogObjectTypes;
  const candidates = useMemo(() => cleanupQueueCandidates(response?.candidates ?? [], objectTypes), [objectTypes, response]);

  function actionTargets(selected: CleanupCandidate[]) {
    if (response?.supportsScopedObjectTypes) return { objectTypes: selected.map(candidate => ontologyObjectTypeReference(candidate.objectType)) };
    const objectTypeIds = selected.map(candidate => candidate.objectType.id);
    if (objectTypeIds.some(id => objectTypes.filter(objectType => objectType.id === id).length !== 1)) {
      throw new Error(i18n.t("common.notAvailable"));
    }
    return { objectTypeIds };
  }

  const saveSettings = async (next: OntologyCleanupSettings) => {
    const signal = scopeController.current?.signal;
    if (!canEdit || !projectId || !signal || signal.aborted) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      await apiPut(withProjectIdQuery("/api/ontology/cleanup", projectId), {
        projectId,
        settings: next
      }, { signal });
      if (await load(signal) && !signal.aborted) onViewChange("cleanup");
    } catch (saveError) {
      if (!signal.aborted) setError(errorMessage(saveError, i18n.t("cleanup.requestFailed")));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const runAction = async (action: CleanupAction, selected: CleanupCandidate[]) => {
    const signal = scopeController.current?.signal;
    if (!canEdit || !projectId || !selected.length || !signal || signal.aborted) return false;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      if (action === "snoozed") {
        await apiPost(queueQuery("/api/ontology/cleanup/snooze"), {
          projectId,
          ...actionTargets(selected),
          until: new Date(Date.now() + 30 * 86_400_000).toISOString()
        }, { signal });
        return await load(signal);
      }
      if (action === "deprecated") {
        setDeprecationCandidates(selected);
        setDeprecationReason("");
        setDeprecationDeadline("");
        setReplacementObjectTypeId("");
        return false;
      }
      const objectTypeBindings = selected.flatMap(({ objectType }) => {
        const binding = objectTypeDeleteBinding(objectType.id, objectType, projectId);
        return binding ? [binding] : [];
      });
      const preflight = await apiPost<FoundryConfigOntologyResourcesDeletePreflightResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete/preflight",
        {
          projectId,
          branchId,
          objectTypeIds: selected.map((candidate) => candidate.objectType.id),
          ...(objectTypeBindings.length ? { objectTypeBindings } : {}),
          actionTypeIds: []
        },
        { signal }
      );
      if (signal.aborted) return false;
      setDeleteCandidates(selected);
      setDeletePreflight(preflight);
      return false;
    } catch (actionError) {
      if (!signal.aborted) setError(errorMessage(actionError, i18n.t("cleanup.requestFailed")));
      return false;
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const finishProposal = async (
    draftId: string,
    selected: CleanupCandidate[],
    action: Exclude<CleanupAction, "snoozed">,
    signal: AbortSignal
  ) => {
    let historyError: string | null = null;
    try {
      await apiPost(queueQuery("/api/ontology/cleanup/actions"), { projectId, ...actionTargets(selected), action }, { signal });
    } catch (actionError) {
      historyError = errorMessage(actionError, i18n.t("cleanup.requestFailed"));
    }
    if (signal.aborted) return;
    onRefresh();
    onOpenReviewDraft(draftId);
    await load(signal);
    if (historyError && !signal.aborted) setError(historyError);
  };

  const createDeprecationProposal = async () => {
    const signal = scopeController.current?.signal;
    if (!canEdit || !projectId || !signal || signal.aborted || !deprecationCandidates.length || !deprecationReason.trim() || !deprecationDeadline) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      const deadline = `${deprecationDeadline}T23:59:59.999Z`;
      const requests = deprecationCandidates.map(({ objectType: { pluralName, ...objectType } }) => {
        const binding = projectBindingFromUnknown(objectType);
        return {
          projectId,
          branchId,
          resourceId: binding?.resourceId,
          resourceType: binding?.resourceType,
          title: i18n.t("cleanup.proposal.deprecateTitle", { id: objectType.id }),
          notes: [i18n.t("cleanup.proposal.deprecateNote")],
          objectType: {
            ...objectTypeDraftPayload(objectType),
            projectBinding: binding,
            ...(pluralName ? { pluralName } : {}),
            developmentStatus: "deprecated",
            deprecation: {
              reason: deprecationReason.trim(),
              deadline,
              ...(deprecationCandidates.length === 1 && replacementObjectTypeId
                ? { replacementObjectTypeId }
                : {})
            }
          }
        };
      });
      const oneRequest = requests.length === 1 ? requests[0] : undefined;
      const endpoint = "/api/foundry-config/drafts/object-types";
      const draftId = oneRequest
        ? (await apiPost<FoundryConfigDraftResponse>(endpoint, oneRequest, { signal })).draft.draftId
        : (await apiPost<{ drafts: FoundryConfigDraftResponse["draft"][] }>(endpoint, { drafts: requests }, { signal })).drafts[0]?.draftId;
      if (signal.aborted) return;
      if (!draftId) throw new Error(i18n.t("cleanup.requestFailed"));
      setDeprecationCandidates([]);
      setDeprecationReason("");
      setDeprecationDeadline("");
      setReplacementObjectTypeId("");
      await finishProposal(draftId, deprecationCandidates, "deprecated", signal);
    } catch (deprecationError) {
      if (!signal.aborted) setError(errorMessage(deprecationError, i18n.t("cleanup.requestFailed")));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const createDeleteProposal = async () => {
    const signal = scopeController.current?.signal;
    if (!canEdit || !projectId || !signal || signal.aborted || !deletePreflight?.canCreateDraft || !deleteCandidates.length) return;
    setBusy(true);
    setError(null);
    setErrorRetryable(false);
    try {
      const objectTypeIds = deleteCandidates.map((candidate) => candidate.objectType.id);
      const objectTypeBindings = deletePreflight.objectTypes.flatMap((item) => {
        const binding = objectTypeDeleteBinding(item.objectTypeId, item, projectId);
        return binding ? [binding] : [];
      });
      const created = await apiPost<FoundryConfigDraftResponse>(
        "/api/foundry-config/drafts/ontology-resources/delete",
        {
          projectId,
          branchId,
          objectTypeIds,
          ...(objectTypeBindings.length ? { objectTypeBindings } : {}),
          actionTypeIds: [],
          title: i18n.t("cleanup.proposal.deleteTitle", { count: i18n.number(objectTypeIds.length) }),
          notes: [i18n.t("cleanup.proposal.deleteNote")]
        },
        { signal }
      );
      if (signal.aborted) return;
      setDeletePreflight(null);
      setDeleteCandidates([]);
      await finishProposal(created.draft.draftId, deleteCandidates, "deleted", signal);
    } catch (deleteError) {
      if (!signal.aborted) setError(errorMessage(deleteError, i18n.t("cleanup.requestFailed")));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };

  const closeDeletePreflight = () => {
    if (busy) return;
    setDeletePreflight(null);
    setDeleteCandidates([]);
  };

  const closeDeprecationProposal = () => {
    if (busy) return;
    setDeprecationCandidates([]);
    setError(null);
  };

  if (!projectId) {
    return <Callout intent="warning">{i18n.t("cleanup.projectRequired")}</Callout>;
  }

  if (!response && !error) {
    return <div className="ontology-cleanup"><Spinner size={24} /></div>;
  }

  const errorCallout = error ? (
    <Callout intent="danger" role="alert" title={i18n.t(errorRetryable ? "cleanup.loadErrorTitle" : "cleanup.requestFailed")}>
      <p>{error}</p>
      {errorRetryable ? (
        <Button
          icon="refresh"
          loading={loading}
          small
          text={i18n.t("cleanup.retry")}
          onClick={() => {
            const signal = scopeController.current?.signal;
            if (signal) void load(signal);
          }}
        />
      ) : null}
    </Callout>
  ) : null;

  if (!response) return errorCallout;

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
      <span hidden ref={dialogAnchor} />
      {deprecationCandidates.length ? null : errorCallout}
      <OntologyCleanupQueue
        canEdit={canEdit}
        busy={busy}
        candidates={candidates}
        objectTypes={objectTypes}
        usageCoverage={response?.usageCoverage}
        unusedCheckEnabled={response?.settings.flags.some((flag) => flag.id === "unused" && flag.enabled)}
        onAction={runAction}
        onOpenSettings={() => onViewChange("cleanupFlags")}
      />
      <Dialog
        className="ontology-cleanup-deprecation-dialog"
        isOpen={deprecationCandidates.length > 0}
        portalContainer={dialogAnchor.current?.closest<HTMLElement>(".app-shell") ?? undefined}
        portalClassName="ontology-cleanup-deprecation-portal"
        title={i18n.t("cleanup.deprecationDialogTitle", { count: i18n.number(deprecationCandidates.length) })}
        onClose={closeDeprecationProposal}
      >
        <DialogBody>
          {errorCallout}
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
                  .filter(objectType => objectTypes.filter(candidate => candidate.id === objectType.id).length === 1)
                  .map((objectType) => <option key={objectType.id} value={objectType.id}>{objectLabel(objectType)}</option>)}
              </HTMLSelect>
            </FormGroup>
          ) : null}
        </DialogBody>
        <DialogFooter actions={(
          <>
            <Button disabled={busy} onClick={closeDeprecationProposal}>{i18n.t("common.cancel")}</Button>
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
        cancelButtonText={deletePreflight?.canCreateDraft ? i18n.t("common.cancel") : undefined}
        className="ontology-cleanup-preflight"
        portalContainer={dialogAnchor.current?.closest<HTMLElement>(".app-shell") ?? undefined}
        confirmButtonText={i18n.t(deletePreflight?.canCreateDraft ? "cleanup.createDeletionProposal" : "common.close")}
        canEscapeKeyCancel={!busy}
        canOutsideClickCancel={!busy}
        intent="danger"
        isOpen={canEdit && deletePreflight !== null}
        loading={busy}
        onCancel={closeDeletePreflight}
        onConfirm={deletePreflight?.canCreateDraft ? () => void createDeleteProposal() : closeDeletePreflight}
      >
        {deletePreflight?.canCreateDraft ? (
          <>
            <p>
              {i18n.t("cleanup.deletionPreflightPassed", {
                objectTypes: i18n.number(deletePreflight.deletionImpact.objectTypeCount),
                links: i18n.number(deletePreflight.deletionImpact.linkTypeCount),
                queryPatterns: i18n.number(deletePreflight.deletionImpact.queryPatternCount)
              })}
            </p>
            <ul aria-label={i18n.t("managerNav.objectTypes")}>
              {deletePreflight.objectTypes.map((item) => (
                <li key={ontologyScopedResourceKey({ id: item.objectTypeId, projectBinding: item.projectBinding })}>
                  <strong>{item.objectTypeLabel}</strong> <code>{item.objectTypeId}</code>
                  {item.projectBinding?.resourceId ? <span className="bp6-text-muted"> ({item.projectBinding.resourceName ?? item.projectBinding.resourceId})</span> : null}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Callout intent="danger">
            <p>{i18n.t("cleanup.deletionPreflightBlocked")}</p>
            {deletePreflight?.validation.errors.length ? (
              <ul>
                {deletePreflight.validation.errors.map((message) => <li key={message}>{message}</li>)}
              </ul>
            ) : null}
          </Callout>
        )}
      </Alert>
    </>
  );
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}
