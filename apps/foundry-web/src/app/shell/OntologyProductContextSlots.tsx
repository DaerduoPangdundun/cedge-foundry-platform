import { Button } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import type { I18nApi } from "../../i18n";
import type { OntologyCreateKind } from "../../shared/types";
import { useProductContextActions } from "../../components/layout/ProductContextActions";
import { OntologyBranchSelector } from "../../components/layout/OntologyBranchSelector";
import { OntologyCreateMenuButton } from "../../components/layout/TopNav";

export function OntologyProductContextSlots({
  branchId,
  editCount,
  inReviewCount,
  i18n,
  isLanding,
  submitCount,
  saving,
  canEditOntology,
  onCreateOntologyResource,
  onSaveWorkspace,
  onBranchChange,
  projectId
}: {
  branchId: string;
  editCount: number;
  inReviewCount: number;
  i18n: I18nApi;
  isLanding: boolean;
  submitCount: number;
  saving: boolean;
  canEditOntology: boolean;
  onCreateOntologyResource: (kind: OntologyCreateKind) => void;
  onSaveWorkspace: () => void;
  onBranchChange: (branchId: string) => void;
  projectId?: string;
}) {
  const handlersRef = useRef({ onCreateOntologyResource, onSaveWorkspace });
  handlersRef.current = { onCreateOntologyResource, onSaveWorkspace };

  const actions = useMemo(() => (
    <div className="ontology-product-context-actions">
      {!isLanding ? (
        <>
          {editCount > 0 ? <span className="ontology-edits-count">{i18n.t("common.edits", { count: editCount })}</span> : null}
          <Button
            className="ontology-save-action"
            intent="success"
            loading={saving}
            disabled={!canEditOntology || !editCount}
            onClick={() => {
              if (projectId && submitCount === 0 && inReviewCount > 0) {
                window.location.assign(`/foundry?section=controlPanel&controlPanelView=approvals&projectId=${encodeURIComponent(projectId)}`);
              } else handlersRef.current.onSaveWorkspace();
            }}
          >
            {i18n.t(submitCount > 0
              ? "reviewChanges.title"
              : inReviewCount > 0
                ? "reviewChanges.awaitingApproval"
                : "common.save")}
          </Button>
        </>
      ) : null}
      <OntologyBranchSelector
        branchId={branchId}
        canCreate={canEditOntology}
        i18n={i18n}
        key={projectId}
        onBranchChange={onBranchChange}
        projectId={projectId}
      />
      {canEditOntology ? (
        <OntologyCreateMenuButton
          isOntologyApp
          saving={saving}
          onCreateOntologyResource={(kind) => handlersRef.current.onCreateOntologyResource(kind)}
        />
      ) : null}
    </div>
  ), [branchId, canEditOntology, editCount, i18n, inReviewCount, isLanding, onBranchChange, projectId, saving, submitCount]);

  useProductContextActions(actions);

  return null;
}

