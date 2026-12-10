import {
  Button,
  Callout,
  Card,
  Checkbox,
  HTMLTable,
  Icon,
  NonIdealState,
  Popover,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { ontologyResourceBinding, type OntologyCleanupUsageCoverage } from "#shared/ontology";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import {
  cleanupCandidateKey,
  objectLabel,
  type CleanupAction,
  type CleanupCandidate,
  type CleanupObjectType,
  type CleanupPriority
} from "./OntologyCleanupModel";
import {
  cleanupFlagLabel,
  cleanupPriorityLabel
} from "./OntologyCleanupLabels";

const CLEANUP_ACTION_LABEL_KEYS: Record<CleanupAction, MessageKey> = {
  snoozed: "cleanup.action.snoozed",
  deprecated: "cleanup.action.deprecated",
  deleted: "cleanup.action.deleted"
};

export function OntologyCleanupQueue({
  canEdit = true,
  candidates,
  objectTypes,
  usageCoverage,
  unusedCheckEnabled = true,
  busy = false,
  onAction,
  onOpenSettings
}: {
  canEdit?: boolean;
  candidates: CleanupCandidate[];
  objectTypes: CleanupObjectType[];
  usageCoverage?: OntologyCleanupUsageCoverage;
  unusedCheckEnabled?: boolean;
  busy?: boolean;
  onAction: (action: CleanupAction, candidates: CleanupCandidate[]) => Promise<boolean>;
  onOpenSettings: () => void;
}) {
  const i18n = useI18n();
  const partialUsage = usageCoverage?.complete === false;
  const unusedCheckPaused = unusedCheckEnabled && partialUsage;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [priorityFilters, setPriorityFilters] = useState<CleanupPriority[]>([]);
  const [actionFilters, setActionFilters] = useState<CleanupAction[]>([]);
  const visibleCandidates = candidates.filter((candidate) => {
    if (actionFilters.length > 0 && (!candidate.lastAction || !actionFilters.includes(candidate.lastAction))) return false;
    return priorityFilters.length === 0 || priorityFilters.includes(candidate.priority);
  });
  const candidateIds = useMemo(
    () => new Set(candidates.map(cleanupCandidateKey)),
    [candidates]
  );
  const activeSelectedIds = useMemo(
    () => new Set(selectedIds.filter((id) => candidateIds.has(id))),
    [candidateIds, selectedIds]
  );
  const countsById = useMemo(() => {
    const counts = new Map<string, number>();
    for (const objectType of objectTypes) counts.set(objectType.id, (counts.get(objectType.id) ?? 0) + 1);
    return counts;
  }, [objectTypes]);
  const selected = visibleCandidates.filter((candidate) => activeSelectedIds.has(cleanupCandidateKey(candidate)));
  const allVisibleSelected = visibleCandidates.length > 0 && selected.length === visibleCandidates.length;
  const toggleAllVisible = () => {
    if (busy) return;
    setSelectedIds((current) => {
      const visibleIds = new Set(visibleCandidates.map(cleanupCandidateKey));
      if (allVisibleSelected) {
        return current.filter((id) => !visibleIds.has(id) && candidateIds.has(id));
      }
      return Array.from(new Set([
        ...current.filter((id) => candidateIds.has(id)),
        ...visibleIds
      ]));
    });
  };
  const runAction = async (action: CleanupAction) => {
    if (!canEdit || busy || !selected.length) return;
    if (await onAction(action, selected)) setSelectedIds([]);
  };

  return (
    <section className="ontology-cleanup">
      {unusedCheckPaused && usageCoverage ? <CleanupUsageCoverageCallout coverage={usageCoverage} /> : null}
      <Card className="ontology-cleanup-table-card" elevation={0}>
        <div className="ontology-cleanup-table-card__title">
          <Checkbox
            checked={allVisibleSelected}
            disabled={!canEdit || busy}
            indeterminate={selected.length > 0 && !allVisibleSelected}
            label={i18n.t("managerNav.objectTypes")}
            onChange={toggleAllVisible}
          />
          <Tag minimal>{i18n.number(visibleCandidates.length)} / {i18n.number(objectTypes.length)}</Tag>
          <div className="ontology-cleanup-toolbar">
            <Button
              disabled={!canEdit || !selected.length || busy}
              loading={busy}
              minimal
              text={i18n.t("cleanup.action.snooze")}
              onClick={() => void runAction("snoozed")}
            />
            <Button
              disabled={!canEdit || !selected.length || busy}
              minimal
              text={i18n.t("cleanup.action.deprecate")}
              onClick={() => void runAction("deprecated")}
            />
            <Button
              aria-label={i18n.t("cleanup.action.delete")}
              disabled={!canEdit || !selected.length || busy}
              icon="trash"
              intent="danger"
              minimal
              onClick={() => void runAction("deleted")}
            />
            <Popover
              content={(
                <CleanupFilters
                  actionFilters={actionFilters}
                  disabled={busy}
                  priorityFilters={priorityFilters}
                  onActionFiltersChange={setActionFilters}
                  onPriorityFiltersChange={setPriorityFilters}
                />
              )}
              placement="bottom-start"
            >
              <Button aria-label={i18n.t("cleanup.filter")} disabled={busy} icon="filter" minimal />
            </Popover>
            <span className="ontology-cleanup-toolbar__divider" aria-hidden="true" />
            <Button
              className="ontology-cleanup-toolbar__settings"
              disabled={busy}
              icon="flag"
              minimal
              text={i18n.t("cleanup.adjustSettings")}
              onClick={onOpenSettings}
            />
          </div>
        </div>

        {visibleCandidates.length ? (
          <HTMLTable className="ontology-cleanup-table" interactive>
            <thead>
              <tr>
                <th>
                  <Checkbox
                    aria-label={i18n.t("cleanup.selectAll")}
                    checked={allVisibleSelected}
                    disabled={!canEdit || busy}
                    indeterminate={selected.length > 0 && !allVisibleSelected}
                    onChange={toggleAllVisible}
                  />
                </th>
                <th>{i18n.t("cleanup.column.name")}</th>
                <th>{i18n.t("cleanup.column.groups")}</th>
                <th>{i18n.t("cleanup.column.priority")}</th>
                <th>{i18n.t("cleanup.column.flags")}</th>
                <th>{i18n.t("cleanup.column.reads")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleCandidates.map((candidate) => {
                const key = cleanupCandidateKey(candidate);
                return (
                  <CleanupCandidateRow
                    candidate={candidate}
                    checked={activeSelectedIds.has(key)}
                    disabled={!canEdit || busy}
                    key={key}
                    partialUsage={partialUsage || candidate.usage?.attributionComplete === false}
                    showBinding={(countsById.get(candidate.objectType.id) ?? 0) > 1}
                    onCheckedChange={() => setSelectedIds((current) => current.includes(key)
                      ? current.filter(id => id !== key) : [...current, key])}
                  />
                );
              })}
            </tbody>
          </HTMLTable>
        ) : (
          <NonIdealState
            className="ontology-cleanup-empty"
            description={i18n.t(unusedCheckPaused ? "cleanup.usageCoverage.emptyDescription" : "cleanup.emptyDescription")}
            icon="tick-circle"
            title={i18n.t("cleanup.emptyTitle")}
          />
        )}
      </Card>
    </section>
  );
}

function CleanupUsageCoverageCallout({ coverage }: { coverage: OntologyCleanupUsageCoverage }) {
  const i18n = useI18n();
  const reason = coverage.reason ?? (coverage.truncated ? "query_limit" : "history_pending");
  const dateOptions = { dateStyle: "medium", timeStyle: "short" } as const;
  const earliestRecorded = coverage.startedAt;
  const history = reason === "history_pending" && earliestRecorded
    && Number.isFinite(Date.parse(earliestRecorded)) && Number.isFinite(Date.parse(coverage.windowStart))
    ? i18n.t("cleanup.usageCoverage.observedHistory", {
      start: i18n.dateTime(coverage.windowStart, dateOptions),
      observed: i18n.dateTime(earliestRecorded, dateOptions)
    })
    : null;
  const descriptions = {
    history_pending: "cleanup.usageCoverage.pendingDescription",
    query_limit: "cleanup.usageCoverage.truncatedDescription",
    read_incomplete: "cleanup.usageCoverage.readIncomplete",
    read_unavailable: "cleanup.usageCoverage.readUnavailable"
  } as const;
  return (
    <Callout
      intent={reason === "history_pending" ? "primary" : "warning"}
      title={i18n.t(reason === "query_limit" ? "cleanup.usageCoverage.truncatedTitle" : "cleanup.usageCoverage.pendingTitle")}
    >
      <div>{i18n.t(descriptions[reason], { days: i18n.number(coverage.windowDays) })}</div>
      {reason === "history_pending" ? <div>{history ?? i18n.t("cleanup.usageCoverage.noRecords")}</div> : null}
      <div>{i18n.t("cleanup.usageCoverage.otherChecks")}</div>
    </Callout>
  );
}

function CleanupCandidateRow({
  candidate,
  checked,
  disabled,
  partialUsage,
  showBinding,
  onCheckedChange
}: {
  candidate: CleanupCandidate;
  checked: boolean;
  disabled: boolean;
  partialUsage: boolean;
  showBinding: boolean;
  onCheckedChange: () => void;
}) {
  const i18n = useI18n();
  const objectType = candidate.objectType;
  const scopeLabel = showBinding ? objectType.projectBinding?.resourceName ?? objectType.resourceName
    ?? ontologyResourceBinding(objectType).resourceId ?? i18n.t("objectWizard.currentProject") : undefined;
  const name = objectLabel(objectType);
  return (
    <tr>
      <td>
        <Checkbox
          aria-label={i18n.t("cleanup.selectObject", { name: scopeLabel ? `${name} (${scopeLabel})` : name })}
          checked={checked}
          disabled={disabled}
          onChange={onCheckedChange}
        />
      </td>
      <td>
        <div className="ontology-cleanup-name">
          <span className="ontology-cleanup-name__icon"><Icon icon="cube" /></span>
          <span className="ontology-cleanup-name__identity">
            <strong>{name}</strong>
            <small>{candidate.objectType.id}</small>
            {scopeLabel ? <small title={scopeLabel}>{scopeLabel}</small> : null}
            {candidate.lastAction ? (
              <Tag minimal>{i18n.t(CLEANUP_ACTION_LABEL_KEYS[candidate.lastAction])}</Tag>
            ) : null}
          </span>
        </div>
      </td>
      <td>{candidate.objectType.groups?.length ? candidate.objectType.groups.join(", ") : "—"}</td>
      <td>
        {candidate.flags.length
          ? <Tag minimal className={`cleanup-priority cleanup-priority--${candidate.priority}`}>{cleanupPriorityLabel(i18n, candidate.priority)}</Tag>
          : "—"}
      </td>
      <td>
        <div className="ontology-cleanup-flags">
          {candidate.flags.length
            ? candidate.flags.map((flag) => <Tag key={flag.id} minimal>{cleanupFlagLabel(i18n, flag.id)}</Tag>)
            : <Tag minimal>{i18n.t("cleanup.pendingEvaluation")}</Tag>}
        </div>
      </td>
      <td>{readsLabel(candidate.usage?.reads)}</td>
    </tr>
  );

  function readsLabel(reads: number | undefined): string {
    if (reads === undefined) return "—";
    if (!partialUsage) return i18n.number(reads);
    return reads === 0
      ? i18n.t("cleanup.usageCoverage.unknownReads")
      : i18n.t("cleanup.usageCoverage.observedReads", { count: i18n.number(reads) });
  }
}

function CleanupFilters({
  actionFilters,
  disabled,
  priorityFilters,
  onActionFiltersChange,
  onPriorityFiltersChange
}: {
  actionFilters: CleanupAction[];
  disabled: boolean;
  priorityFilters: CleanupPriority[];
  onActionFiltersChange: (values: CleanupAction[]) => void;
  onPriorityFiltersChange: (values: CleanupPriority[]) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="ontology-cleanup-filters">
      <strong>{i18n.t("cleanup.filter")}</strong>
      <small>{i18n.t("cleanup.column.priority")}</small>
      {(["high", "medium", "low"] as CleanupPriority[]).map((priority) => (
        <Checkbox
          checked={priorityFilters.includes(priority)}
          disabled={disabled}
          key={priority}
          label={cleanupPriorityLabel(i18n, priority)}
          onChange={() => onPriorityFiltersChange(toggleValue(priorityFilters, priority))}
        />
      ))}
      <small>{i18n.t("cleanup.actions")}</small>
      {(["snoozed", "deprecated", "deleted"] as CleanupAction[]).map((action) => (
        <Checkbox
          checked={actionFilters.includes(action)}
          disabled={disabled}
          key={action}
          label={i18n.t(CLEANUP_ACTION_LABEL_KEYS[action])}
          onChange={() => onActionFiltersChange(toggleValue(actionFilters, action))}
        />
      ))}
    </div>
  );
}

function toggleValue<T>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}
