import { Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  OntologyWorkingStateHistoryEvent,
  OntologyWorkingStateHistoryResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import type { PlatformProjectResponse } from "#shared/projects";
import type {
  PlatformProjectRecord,
  ProjectResourceBinding
} from "../../../shared/types";
import { apiGet } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import {
  interfaceHistoryRows,
  interfacePermissionModel,
  interfaceWorkingStates
} from "./OntologyInterfaceGovernanceModel";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";

export function InterfacePermissionsPanel({
  copy,
  interfaceId,
  projectBinding
}: {
  copy: InterfaceCopy;
  interfaceId: string;
  projectBinding?: ProjectResourceBinding;
}) {
  const [projects, setProjects] = useState<PlatformProjectRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(projectBinding?.projectId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const projectId = projectBinding?.projectId;
    if (!projectId) {
      setProjects([]);
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void apiGet<PlatformProjectResponse>(`/api/projects/${encodeURIComponent(projectId)}`, {
      signal: controller.signal
    }).then((response) => {
      if (!controller.signal.aborted) setProjects(response.project ? [response.project] : []);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [projectBinding?.projectId]);

  const model = interfacePermissionModel(projectBinding, projects);
  return (
    <section className="ontology-interface-panel ontology-interface-governance-panel">
      <GovernanceHeading
        description={copy.interfacePermissionsDescription}
        icon="lock"
        title={copy.permissions}
      />
      {loading ? <LoadingState copy={copy} /> : error ? (
        <Callout intent="danger" title={copy.permissionsUnavailable}>{error}</Callout>
      ) : model.mode === "ontology_roles" ? (
        <div className="ontology-interface-governance-card">
          <div className="ontology-interface-governance-card__heading">
            <span><Icon icon="people" /><strong>{copy.ontologyRoles}</strong></span>
            <Tag minimal>{copy.legacyPermissionModel}</Tag>
          </div>
          <p>{copy.ontologyRolesDescription}</p>
        </div>
      ) : (
        <div className="ontology-interface-governance-card">
          <div className="ontology-interface-governance-card__heading">
            <span><Icon icon="folder-close" /><strong>{model.project?.name ?? model.binding?.projectId}</strong></span>
            <Tag intent="primary" minimal>{copy.projectPermissioning}</Tag>
          </div>
          <dl className="ontology-interface-governance-facts">
            <div><dt>{copy.project}</dt><dd>{model.project?.name ?? model.binding?.projectId}</dd></div>
            <div><dt>{copy.effectiveRole}</dt><dd><Tag minimal>{roleLabel(copy, model.project?.effectiveAccess?.role ?? undefined)}</Tag></dd></div>
            <div><dt>{copy.resource}</dt><dd><code>{model.binding?.resourceId ?? interfaceId}</code></dd></div>
            <div><dt>{copy.resourceType}</dt><dd>{model.binding?.resourceType ?? copy.interfaceType}</dd></div>
          </dl>
          <Callout icon="info-sign">{copy.projectPermissionsInherited}</Callout>
        </div>
      )}
    </section>
  );
}

export function InterfaceHistoryPanel({
  copy,
  interfaceId,
  projectBinding
}: {
  copy: InterfaceCopy;
  interfaceId: string;
  projectBinding?: ProjectResourceBinding;
}) {
  const i18n = useI18n();
  const [states, setStates] = useState<OntologyWorkingStatesResponse["workingStates"]>([]);
  const [eventsByState, setEventsByState] = useState<Map<string, OntologyWorkingStateHistoryEvent[]>>(new Map());
  const [loading, setLoading] = useState(Boolean(projectBinding?.projectId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectBinding?.projectId) {
      setStates([]);
      setEventsByState(new Map());
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const query = `projectId=${encodeURIComponent(projectBinding.projectId)}`;
    setLoading(true);
    setError(null);
    void apiGet<OntologyWorkingStatesResponse>(
      `/api/ontology/working-states?${query}&limit=500`,
      { signal: controller.signal }
    ).then(async (response) => {
      const matching = interfaceWorkingStates(interfaceId, response.workingStates);
      const histories = await Promise.all(matching.map(async (state) => {
        const history = await apiGet<OntologyWorkingStateHistoryResponse>(
          `/api/ontology/working-states/${encodeURIComponent(state.workingStateId)}/history?${query}&limit=200`,
          { signal: controller.signal }
        );
        return [state.workingStateId, history.events] as const;
      }));
      if (controller.signal.aborted) return;
      setStates(matching);
      setEventsByState(new Map(histories));
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [interfaceId, projectBinding?.projectId]);

  const rows = useMemo(
    () => interfaceHistoryRows(states, eventsByState),
    [eventsByState, states]
  );
  return (
    <section className="ontology-interface-panel ontology-interface-governance-panel">
      <GovernanceHeading
        description={copy.interfaceHistoryDescription}
        icon="history"
        title={copy.history}
      />
      {!projectBinding?.projectId ? (
        <Callout icon="info-sign">{copy.historyRequiresProject}</Callout>
      ) : loading ? <LoadingState copy={copy} /> : error ? (
        <Callout intent="danger" title={copy.historyUnavailable}>{error}</Callout>
      ) : rows.length ? (
        <div className="ontology-interface-history-list">
          {rows.map((row) => (
            <article className="ontology-interface-history-row" key={row.eventId}>
              <span className="ontology-interface-history-row__marker"><Icon icon="history" /></span>
              <div>
                <div className="ontology-interface-history-row__heading">
                  <strong>{row.eventType}</strong>
                  <Tag minimal>{row.phase}</Tag>
                </div>
                <p>{row.title}</p>
                <small>
                  {i18n.dateTime(row.createdAt)}
                  {row.actor ? ` · ${row.actor}` : ""}
                  {` · ${copy.revision} ${row.revision}`}
                </small>
                <code>{row.workingStateId}</code>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="ontology-interface-governance-empty">
          <Icon icon="history" size={24} />
          <strong>{copy.noHistory}</strong>
          <p>{copy.noHistoryDescription}</p>
        </div>
      )}
    </section>
  );
}

function GovernanceHeading({
  description,
  icon,
  title
}: {
  description: string;
  icon: "history" | "lock";
  title: string;
}) {
  return (
    <div className="ontology-interface-panel__heading">
      <div><h2><Icon icon={icon} /> {title}</h2><p>{description}</p></div>
    </div>
  );
}

function LoadingState({ copy }: { copy: InterfaceCopy }) {
  return <div className="ontology-interface-governance-loading"><Spinner size={18} />{copy.loadingGovernance}</div>;
}

function roleLabel(copy: InterfaceCopy, role: PlatformProjectRecord["role"] | undefined) {
  if (role === "owner") return copy.owner;
  if (role === "member") return copy.member;
  if (role === "viewer") return copy.viewer;
  return copy.unknownRole;
}
