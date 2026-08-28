import { Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { ApiError, apiPost } from "../../../shared/api";
import type { ProjectResourceBinding } from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";

type LinkChangeSeverity = "none" | "low" | "medium" | "high" | "critical";

type LinkFieldChange = {
  path: string;
  category: "metadata" | "application_contract" | "runtime_contract" | "data_contract";
  severity: Exclude<LinkChangeSeverity, "none">;
  before?: unknown;
  after?: unknown;
  breaking: boolean;
  requiresObjectIndexRematerialization: boolean;
};

type LinkChangeImpact = {
  ok: boolean;
  kind: "ontology_link_change_impact";
  status: "no_change" | "ready" | "blocked";
  baselineDigest: string;
  candidateDigest: string;
  changes: LinkFieldChange[];
  summary: {
    changeCount: number;
    highestSeverity: LinkChangeSeverity;
    breaking: boolean;
    requiresObjectIndexRematerialization: boolean;
    requiresRuntimeRelationshipRebuild: boolean;
    publishable: boolean;
    blockers: string[];
    warnings: string[];
  };
};

export function LinkTypeChangeImpactPanel({
  draft,
  editing,
  projectBinding,
  onPublishableChange
}: {
  draft: OntologyAuxiliaryResourceDraft;
  editing: boolean;
  projectBinding?: ProjectResourceBinding;
  onPublishableChange: (publishable: boolean) => void;
}) {
  const i18n = useI18n();
  const [impact, setImpact] = useState<LinkChangeImpact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const projectId = projectBinding?.projectId ?? "";
  const scopeQuery = useMemo(() => {
    const query = new URLSearchParams({ projectId });
    if (projectBinding?.resourceId) query.set("resourceId", projectBinding.resourceId);
    if (projectBinding?.resourceType) query.set("resourceType", projectBinding.resourceType);
    return query.toString();
  }, [projectBinding?.resourceId, projectBinding?.resourceType, projectId]);

  useEffect(() => {
    if (!editing) {
      setImpact(null);
      setError(null);
      onPublishableChange(true);
      return;
    }
    if (!projectId) {
      setImpact(null);
      setError(i18n.t("ontology.linkWizard.changeImpactMissingScope"));
      onPublishableChange(false);
      return;
    }
    const controller = new AbortController();
    setImpact(null);
    setError(null);
    onPublishableChange(false);
    void apiPost<LinkChangeImpact>(
      `/api/ontology/links/${encodeURIComponent(draft.id)}/change-impact?${scopeQuery}`,
      draft.payload,
      { signal: controller.signal }
    ).then((nextImpact) => {
      setImpact(nextImpact);
      onPublishableChange(nextImpact.summary.publishable);
    }).catch((requestError: unknown) => {
      if (controller.signal.aborted) return;
      const blockedImpact = requestError instanceof ApiError
        ? changeImpactFromUnknown(requestError.body)
        : null;
      if (blockedImpact) {
        setImpact(blockedImpact);
        onPublishableChange(false);
        return;
      }
      setError(requestError instanceof Error ? requestError.message : String(requestError));
      onPublishableChange(false);
    });
    return () => controller.abort();
  }, [draft, editing, i18n, onPublishableChange, projectId, scopeQuery]);

  if (!editing) return null;
  return (
    <section className="ontology-link-change-impact" aria-live="polite">
      <header>
        <span>
          <Icon icon="changes" />
          <strong>{i18n.t("ontology.linkWizard.changeImpactTitle")}</strong>
        </span>
        {impact ? <Tag minimal intent={severityIntent(impact.summary.highestSeverity)}>
          {impact.summary.highestSeverity}
        </Tag> : null}
      </header>
      {!impact && !error ? (
        <p>{i18n.t("ontology.linkWizard.changeImpactLoading")}</p>
      ) : null}
      {error ? (
        <div className="action-type-wizard-submit-error" role="alert">
          <Icon icon="error" />
          <span>{i18n.t("ontology.linkWizard.changeImpactUnavailable", { error })}</span>
        </div>
      ) : null}
      {impact?.status === "no_change" ? (
        <p>{i18n.t("ontology.linkWizard.changeImpactNoChanges")}</p>
      ) : null}
      {impact?.changes.length ? (
        <>
          <p>{i18n.t("ontology.linkWizard.changeImpactSummary", {
            count: i18n.number(impact.summary.changeCount),
            severity: impact.summary.highestSeverity
          })}</p>
          <div className="ontology-link-change-impact__changes">
            {impact.changes.map((change) => (
              <article key={change.path}>
                <span><code>{change.path}</code><Tag minimal>{change.category}</Tag></span>
                <small>{displayValue(change.before)} → {displayValue(change.after)}</small>
              </article>
            ))}
          </div>
        </>
      ) : null}
      {impact?.summary.breaking ? (
        <p className="ontology-link-change-impact__warning">
          <Icon icon="warning-sign" />
          {i18n.t("ontology.linkWizard.changeImpactBreaking")}
        </p>
      ) : null}
      {impact?.summary.requiresObjectIndexRematerialization ? (
        <p className="ontology-link-change-impact__warning">
          <Icon icon="database" />
          {i18n.t("ontology.linkWizard.changeImpactObjectIndex")}
        </p>
      ) : null}
      {impact?.summary.blockers.map((blocker) => (
        <p className="ontology-link-change-impact__blocker" key={blocker}>
          <Icon icon="error" />{blocker}
        </p>
      ))}
    </section>
  );
}

function changeImpactFromUnknown(value: unknown): LinkChangeImpact | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Partial<LinkChangeImpact>;
  return candidate.kind === "ontology_link_change_impact"
    && candidate.summary !== undefined
    && Array.isArray(candidate.changes)
    ? candidate as LinkChangeImpact
    : null;
}

function displayValue(value: unknown): string {
  if (value === undefined) return "∅";
  if (typeof value === "string") return value || "∅";
  return JSON.stringify(value);
}

function severityIntent(severity: LinkChangeSeverity): "danger" | "none" | "primary" | "success" | "warning" {
  if (severity === "critical") return "danger";
  if (severity === "high") return "warning";
  if (severity === "medium") return "primary";
  if (severity === "low") return "success";
  return "none";
}
