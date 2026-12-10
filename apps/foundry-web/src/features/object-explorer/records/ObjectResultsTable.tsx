import type { PlatformObjectRecord } from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import { Button, Callout, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "../../../i18n";
import type { ActionType, ObjectType } from "../../../shared/types";
import {
  loadObjectExplorerActionTypes,
  submitObjectExplorerProposal
} from "../client/objectExplorerClient";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import {
  objectExplorerInlineEditBindings,
  objectExplorerInlineEditProposalRequest,
  objectExplorerInlineEditValue,
  type ObjectExplorerPendingInlineEdit
} from "../domain/objectExplorerInlineEditModel";
import { displayRecordValue } from "../domain/objectExplorerModel";
import { objectExplorerActionMatchesBinding } from "../domain/objectExplorerSelection";
import { objectExplorerPropertyLabel } from "../domain/objectExplorerFilterModel";
import {
  OBJECT_RESULTS_ROW_HEIGHT,
  objectResultsVirtualWindow
} from "./objectResultsVirtualization";

export function ObjectResultsTable({
  actionBinding,
  columns,
  copy,
  loadFailed,
  loading,
  locale,
  objectType,
  projectId,
  records,
  selectedObjectId,
  onSelect
}: {
  actionBinding?: OntologyResourceBinding;
  columns: string[];
  copy: ObjectExplorerCopy;
  loadFailed: boolean;
  loading: boolean;
  locale: Locale;
  objectType: ObjectType;
  projectId?: string | null;
  records: PlatformObjectRecord[];
  selectedObjectId: string | null;
  onSelect: (record: PlatformObjectRecord) => void;
}) {
  const [actions, setActions] = useState<ActionType[]>([]);
  const [actionLoadError, setActionLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<Map<string, ObjectExplorerPendingInlineEdit>>(new Map());
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(560);
  const bindings = useMemo(
    () => objectExplorerInlineEditBindings(objectType, actions),
    [actions, objectType]
  );
  const properties = new Map((objectType.properties ?? []).map((property) => [property.id, property]));
  const pendingEdits = [...pending.values()];
  const activeActionId = pendingEdits[0]?.actionTypeId;
  const virtualWindow = useMemo(() => objectResultsVirtualWindow({
    recordCount: records.length,
    scrollTop,
    viewportHeight
  }), [records.length, scrollTop, viewportHeight]);
  const visibleRecords = records.slice(virtualWindow.startIndex, virtualWindow.endIndex);

  useEffect(() => {
    setPending(new Map());
    setSubmissionError(null);
    setProposalId(null);
    setScrollTop(0);
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [objectType.id]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const updateViewportHeight = () => setViewportHeight(Math.max(1, container.clientHeight));
    updateViewportHeight();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateViewportHeight);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!projectId) {
      setActions([]);
      setActionLoadError(null);
      return;
    }
    const controller = new AbortController();
    setActionLoadError(null);
    void loadObjectExplorerActionTypes(projectId, controller.signal).then((response) => {
      if (!controller.signal.aborted) setActions(response.actionTypes.filter(action => objectExplorerActionMatchesBinding(action, actionBinding)));
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setActions([]);
        setActionLoadError(error instanceof Error ? error.message : String(error));
      }
    });
    return () => controller.abort();
  }, [actionBinding, projectId]);

  function updateInlineEdit(record: PlatformObjectRecord, propertyId: string, rawValue: string) {
    const binding = bindings.get(propertyId);
    if (!binding || (activeActionId && activeActionId !== binding.action.id)) return;
    const key = `${record.objectId}\u0000${propertyId}`;
    const initialValue = record.properties?.[propertyId];
    setProposalId(null);
    setSubmissionError(null);
    setPending((current) => {
      const next = new Map(current);
      if (rawValue === editableDisplayValue(initialValue)) {
        next.delete(key);
      } else {
        next.set(key, {
          actionTypeId: binding.action.id,
          objectId: record.objectId,
          parameterId: binding.parameterId,
          propertyId,
          value: objectExplorerInlineEditValue(
            objectType.properties.find((property) => property.id === propertyId),
            rawValue
          )
        });
      }
      return next;
    });
  }

  async function submitInlineEdits() {
    if (!projectId || !activeActionId || !pendingEdits.length) return;
    const action = actions.find((candidate) => candidate.id === activeActionId);
    if (!action) {
      setSubmissionError("The configured inline edit Action is no longer available.");
      return;
    }
    setSubmitting(true);
    setSubmissionError(null);
    try {
      const request = objectExplorerInlineEditProposalRequest({
        action,
        edits: pendingEdits,
        objectType,
        projectId,
        records
      });
      const response = await submitObjectExplorerProposal(projectId, request);
      setProposalId(response.proposal.proposalId);
      setPending(new Map());
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="object-explorer-results-state" role="status"><Spinner size={28} />{copy.searching}</div>;
  }
  if (loadFailed) return null;
  if (!records.length) {
    return <div className="object-explorer-results-state"><Icon icon="search" />{copy.noRecords}</div>;
  }

  return (
    <div
      className="object-explorer-table-scroll"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      ref={scrollContainerRef}
    >
      <table aria-rowcount={records.length + 1} className="object-explorer-table">
        <thead>
          <tr>
            <th>{copy.objects}</th>
            {columns.map((id) => {
              const property = properties.get(id);
              return <th key={id}>{property ? objectExplorerPropertyLabel(property, locale) : id}</th>;
            })}
            <th />
          </tr>
        </thead>
        <tbody>
          {virtualWindow.topSpacerHeight > 0 ? (
            <tr aria-hidden="true" className="object-explorer-virtual-spacer">
              <td colSpan={columns.length + 2} style={{ height: virtualWindow.topSpacerHeight }} />
            </tr>
          ) : null}
          {visibleRecords.map((record, visibleIndex) => (
            <tr
              aria-rowindex={virtualWindow.startIndex + visibleIndex + 2}
              className={selectedObjectId === record.objectId ? "selected" : ""}
              key={`${record.objectTypeId}:${record.objectId}`}
              style={{ height: OBJECT_RESULTS_ROW_HEIGHT }}
            >
              <td>
                <button className="object-explorer-record-link" onClick={() => onSelect(record)} type="button">
                  <strong>{record.displayName || record.objectId}</strong>
                  <small>{record.objectId}</small>
                </button>
              </td>
              {columns.map((column) => {
                const binding = bindings.get(column);
                const editKey = `${record.objectId}\u0000${column}`;
                const edit = pending.get(editKey);
                const blockedByAnotherAction = Boolean(
                  binding && activeActionId && binding.action.id !== activeActionId
                );
                return (
                  <td key={column}>
                    {binding && projectId ? (
                      <InputGroup
                        aria-label={`Edit ${column} for ${record.objectId}`}
                        disabled={blockedByAnotherAction || submitting}
                        intent={edit ? "primary" : "none"}
                        small
                        title={blockedByAnotherAction
                          ? "Submit or discard the current Action before editing a property bound to another Action."
                          : `Inline edit with ${binding.action.title || binding.action.id}`}
                        value={editableDisplayValue(edit ? edit.value : record.properties?.[column])}
                        onChange={(event) => updateInlineEdit(record, column, event.currentTarget.value)}
                      />
                    ) : displayRecordValue(record.properties?.[column])}
                  </td>
                );
              })}
              <td><Button aria-label={`Open ${record.objectId}`} icon="chevron-right" minimal onClick={() => onSelect(record)} /></td>
            </tr>
          ))}
          {virtualWindow.bottomSpacerHeight > 0 ? (
            <tr aria-hidden="true" className="object-explorer-virtual-spacer">
              <td colSpan={columns.length + 2} style={{ height: virtualWindow.bottomSpacerHeight }} />
            </tr>
          ) : null}
        </tbody>
      </table>
      {actionLoadError ? <Callout compact intent="warning">{actionLoadError}</Callout> : null}
      {pendingEdits.length ? (
        <div className="object-explorer-inline-edit-bar">
          <span>
            <Tag intent="primary">{pendingEdits.length}</Tag>
            {actions.find((candidate) => candidate.id === activeActionId)?.title || activeActionId}
          </span>
          <div>
            <Button
              disabled={submitting}
              text={copy.discardInlineEdits}
              onClick={() => {
                setPending(new Map());
                setSubmissionError(null);
              }}
            />
            <Button
              intent="primary"
              loading={submitting}
              text={copy.submitInlineEdits}
              onClick={() => void submitInlineEdits()}
            />
          </div>
        </div>
      ) : null}
      {submissionError ? <Callout compact intent="danger">{submissionError}</Callout> : null}
      {proposalId ? (
        <Callout compact icon="endorsed" intent="success">
          {copy.inlineEditProposalCreated(proposalId)}
        </Callout>
      ) : null}
    </div>
  );
}

function editableDisplayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
