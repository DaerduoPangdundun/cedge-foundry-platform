import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { record, records, segmentHandle, sourceHandle, text, unwrapToolResponse } from "../domain/value";
import { type CadCandidate } from "../domain/types";

import { parameters } from "../domain/workspace";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadPreview } from './useCadPreview';
import type { useCadHistory } from './useCadHistory';
import type { useCadPricing } from './useCadPricing';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "candidate" | "run" | "sourceEvidence" | "setSourceEvidence" | "setSourceRecords" | "setSelectedCandidateId" | "resetSelection" | "resultsOpen" | "pendingResultFocus" | "setDrawer" | "perform" | "hiddenColorGroups" | "colorMode" | "setSelectedEvidenceIndex"> & Pick<ReturnType<typeof useCadPreview>, "locate"> & Pick<ReturnType<typeof useCadHistory>, "updateRun"> & Pick<ReturnType<typeof useCadPricing>, "restorePriceFor" | "invalidatePriceFor">;

export function useCadSelection(input: Input) {
  const {runTool}=useCadNativeSdk();

  const { candidate, run, sourceEvidence, setSourceEvidence, setSourceRecords, locate, setSelectedCandidateId, updateRun, resetSelection, restorePriceFor, resultsOpen, pendingResultFocus, setDrawer, perform, hiddenColorGroups, colorMode, setSelectedEvidenceIndex, invalidatePriceFor } = input;
  async function readEvidence(more = false, selected = candidate, focus = false) {
    if (!selected || !run) return;
    const primitive = record(selected.primitiveQuery), evidencePage = record(sourceEvidence?.result.page);
    const handle = selected.handles.map(sourceHandle).find(Boolean);
    const query = Object.keys(primitive).length ? primitive : handle ? {table: "entities", handle} : null;
    if (!query) return;
    const result = unwrapToolResponse(await runTool("agent.cad", {...query, ...parameters(run.drawing), operation: "query_evidence", previewFirst: false,
      limit: 20, offset: more ? evidencePage.nextOffset : 0, ...(more ? {expectedSnapshotId: text(evidencePage.snapshotId)} : {})}));
    const loaded = records(result.result.rows);
    setSourceEvidence(result); setSourceRecords(old => more ? [...old, ...loaded] : loaded);
    if (focus) {
      const actual = loaded.map(row => sourceHandle(text(row.handle)) || sourceHandle(text(row.entityId))).find(Boolean);
      if (actual) await locate(actual);
    }
  }

  function chooseCandidate(item: CadCandidate) {
    if (!run) return;
    setSelectedCandidateId(item.id); updateRun({...run, selectedCandidateId: item.id}); resetSelection(); restorePriceFor(run, item);
    if (resultsOpen) {pendingResultFocus.current = {runId: run.id, candidate: item}; setDrawer(null); return;}
    const handles = item.handles.map(sourceHandle).filter((h): h is string => Boolean(h));
    if(item.reviewMarkId)void perform(()=>locate([],[],false,hiddenColorGroups,colorMode,item.reviewMarkId));
    else if (handles.length || item.segmentIds?.length) void perform(() => locate(handles, item.segmentIds?.length ? item.segmentIds : [item.id]));
    else if (item.primitiveQuery) void perform(() => readEvidence(false, item, true));
  }

  function chooseEvidence(row: Record<string, unknown>, index: number) {
    setSelectedEvidenceIndex(index); const handle = segmentHandle(row) || sourceHandle(text(row.handle));
    if (handle) void perform(() => locate(row.segmentId ? [] : handle, row.segmentId ? [text(row.segmentId)] : []));
  }

  function reviewCandidate(checked: boolean, note?: string) {
    if (!run || !candidate) return;
    updateRun({...run, reviews: {...run.reviews, [candidate.id]: {checked, note: note ?? run.reviews[candidate.id]?.note ?? ""}}}); invalidatePriceFor(run, candidate.id);
  }

  function focusResultHandle(handle: string | undefined) {
    if (!handle || !run) return;
    pendingResultFocus.current = {runId: run.id, handle}; setDrawer(null);
  }
  return { readEvidence, chooseCandidate, chooseEvidence, reviewCandidate, focusResultHandle };
}
