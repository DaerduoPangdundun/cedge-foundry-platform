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
import type { OntologyCleanupResponse } from "#shared/ontology";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import {
  objectLabel,
  type CleanupAction,
  type CleanupCandidate,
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
  busy = false,
  onAction,
  onOpenSettings
}: {
  canEdit?: boolean;
  candidates: CleanupCandidate[];
  objectTypes: ObjectType[];
  usageCoverage?: OntologyCleanupResponse["usageCoverage"];
  busy?: boolean;
  onAction: (action: CleanupAction, candidates: CleanupCandidate[]) => Promise<void>;
  onOpenSettings: () => void;
}) {
  const i18n = useI18n();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [priorityFilters, setPriorityFilters] = useState<CleanupPriority[]>([]);
  const [actionFilters, setActionFilters] = useState<CleanupAction[]>([]);
  const queueCandidates = useMemo<CleanupCandidate[]>(() => candidates, [candidates]);
  const visibleCandidates = queueCandidates.filter((candidate) => {
    if (actionFilters.length > 0 && (!candidate.lastAction || !actionFilters.includes(candidate.lastAction))) return false;
    return priorityFilters.length === 0 || priorityFilters.includes(candidate.priority);
  });
  const candidateIds = useMemo(
    () => new Set(queueCandidates.map((candidate) => candidate.objectType.id)),
    [queueCandidates]
  );
  const activeSelectedIds = useMemo(
    () => new Set(selectedIds.filter((id) => candidateIds.has(id))),
    [candidateIds, selectedIds]
  );
  const selected = queueCandidates.filter((candidate) => activeSelectedIds.has(candidate.objectType.id));
  const allVisibleSelected = visibleCandidates.length > 0
    && visibleCandidates.every((candidate) => activeSelectedIds.has(candidate.objectType.id));
  const toggleAllVisible = () => {
    if (busy) return;
    setSelectedIds((current) => {
      const visibleIds = new Set(visibleCandidates.map((candidate) => candidate.objectType.id));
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
    await onAction(action, selected);
    setSelectedIds([]);
  };

  return (
    <section className="ontology-cleanup">
      {usageCoverage && !usageCoverage.complete ? (
        <Callout
          intent="warning"
          title={i18n.t(
            usageCoverage.truncated
              ? "cleanup.usageCoverage.truncatedTitle"
              : "cleanup.usageCoverage.pendingTitle"
          )}
        >
          {i18n.t(
            usageCoverage.truncated
              ? "cleanup.usageCoverage.truncatedDescription"
              : "cleanup.usageCoverage.pendingDescription",
            { days: i18n.number(usageCoverage.windowDays) }
          )}
        </Callout>
      ) : null}
      <Card className="ontology-cleanup-table-card" elevation={0}>
        <div className="ontology-cleanup-table-card__title">
          <Checkbox
            checked={allVisibleSelected}
            disabled={!canEdit || busy}
            indeterminate={activeSelectedIds.size > 0 && !allVisibleSelected}
            label={i18n.t("managerNav.objectTypes")}
            onChange={toggleAllVisible}
          />
          <Tag minimal>{visibleCandidates.length.toLocaleString()} / {objectTypes.length.toLocaleString()}</Tag>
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
              disabled={!canEdit || selected.length < 2 || busy}
              icon="trash"
              intent="danger"
              minimal
              title={selected.length === 1 ? i18n.t("cleanup.deleteRequiresMultiple") : undefined}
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
              disabled={!canEdit || busy}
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
                    indeterminate={activeSelectedIds.size > 0 && !allVisibleSelected}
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
              {visibleCandidates.map((candidate) => (
                <CleanupCandidateRow
                  candidate={candidate}
                  checked={activeSelectedIds.has(candidate.objectType.id)}
                  disabled={!canEdit || busy}
                  key={candidate.objectType.id}
                  onCheckedChange={() => setSelectedIds((current) =>
                    current.includes(candidate.objectType.id)
                      ? current.filter((id) => id !== candidate.objectType.id)
                      : [...current, candidate.objectType.id]
                  )}
                />
              ))}
            </tbody>
          </HTMLTable>
        ) : (
          <NonIdealState
            className="ontology-cleanup-empty"
            description={i18n.t("cleanup.emptyDescription")}
            icon="tick-circle"
            title={i18n.t("cleanup.emptyTitle")}
          />
        )}
      </Card>
    </section>
  );
}

function CleanupCandidateRow({
  candidate,
  checked,
  disabled,
  onCheckedChange
}: {
  candidate: CleanupCandidate;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: () => void;
}) {
  const i18n = useI18n();
  return (
    <tr>
      <td>
        <Checkbox
          aria-label={i18n.t("cleanup.selectObject", { name: objectLabel(candidate.objectType) })}
          checked={checked}
          disabled={disabled}
          onChange={onCheckedChange}
        />
      </td>
      <td>
        <div className="ontology-cleanup-name">
          <span className="ontology-cleanup-name__icon"><Icon icon="cube" /></span>
          <span><strong>{objectLabel(candidate.objectType)}</strong><small>{candidate.objectType.id}</small></span>
        </div>
      </td>
      <td>{candidate.objectType.groups?.length ? candidate.objectType.groups.join(", ") : "—"}</td>
      <td>
        {candidate.flags.length
          ? <Tag className={`cleanup-priority cleanup-priority--${candidate.priority}`}>{cleanupPriorityLabel(i18n, candidate.priority)}</Tag>
          : "—"}
      </td>
      <td>
        <div className="ontology-cleanup-flags">
          {candidate.flags.length
            ? candidate.flags.map((flag) => <Tag key={flag.id} minimal>{cleanupFlagLabel(i18n, flag.id)}</Tag>)
            : <Tag minimal>{i18n.t("cleanup.pendingEvaluation")}</Tag>}
        </div>
      </td>
      <td>{candidate.usage ? candidate.usage.reads.toLocaleString() : "—"}</td>
    </tr>
  );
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
