import type { PlatformObjectRecord } from "#shared/objects";
import { Button, Callout, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { displayRecordValue, recordColumns } from "../domain/objectExplorerModel";
import {
  OBJECT_RESULTS_ROW_HEIGHT,
  objectResultsVirtualWindow
} from "./objectResultsVirtualization";

export function ObjectResultsTable({
  copy,
  error,
  loading,
  objectType,
  projectId,
  records,
  selectedObjectId,
  onSelect
}: {
  copy: ObjectExplorerCopy;
  error: string | null;
  loading: boolean;
  objectType: ObjectType;
  projectId?: string | null;
  records: PlatformObjectRecord[];
  selectedObjectId: string | null;
  onSelect: (record: PlatformObjectRecord) => void;
}) {
  const columns = recordColumns(objectType, records);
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
      if (!controller.signal.aborted) setActions(response.actionTypes);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setActions([]);
        setActionLoadError(error instanceof Error ? error.message : String(error));
      }
    });
    return () => controller.abort();
  }, [projectId]);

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

  if (loading && !records.length) {
    return <div className="object-explorer-results-state"><Spinner size={28} /></div>;
  }
  if (error) {
    return <div className="object-explorer-results-state danger"><Icon icon="error" />{copy.loadFailed}<small>{error}</small></div>;
  }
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
            <th aria-label="Selection" />
            <th>Object</th>
            {columns.map((column) => <th key={column}>{column}</th>)}
            <th />
          </tr>
        </thead>
        <tbody>
          {virtualWindow.topSpacerHeight > 0 ? (
            <tr aria-hidden="true" className="object-explorer-virtual-spacer">
              <td colSpan={columns.length + 3} style={{ height: virtualWindow.topSpacerHeight }} />
            </tr>
          ) : null}
          {visibleRecords.map((record, visibleIndex) => (
            <tr
              aria-rowindex={virtualWindow.startIndex + visibleIndex + 2}
              className={selectedObjectId === record.objectId ? "selected" : ""}
              key={`${record.objectTypeId}:${record.objectId}`}
              style={{ height: OBJECT_RESULTS_ROW_HEIGHT }}
            >
              <td><input aria-label={`Select ${record.objectId}`} type="checkbox" /></td>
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
              <td colSpan={columns.length + 3} style={{ height: virtualWindow.bottomSpacerHeight }} />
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
              text="Discard inline edits"
              onClick={() => {
                setPending(new Map());
                setSubmissionError(null);
              }}
            />
            <Button
              intent="primary"
              loading={submitting}
              text="Submit inline edits"
              onClick={() => void submitInlineEdits()}
            />
          </div>
        </div>
      ) : null}
      {submissionError ? <Callout compact intent="danger">{submissionError}</Callout> : null}
      {proposalId ? (
        <Callout compact icon="endorsed" intent="success">
          Inline edit proposal <code>{proposalId}</code> was created for governed review.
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
