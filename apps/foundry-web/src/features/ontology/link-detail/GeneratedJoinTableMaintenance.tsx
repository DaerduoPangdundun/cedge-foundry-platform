import { Button, Callout, HTMLSelect, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import {
  generatedJoinTableMutationIssues,
  normalizedGeneratedJoinTableMutations,
  type GeneratedJoinTableActivationEvidenceResponse,
  type GeneratedJoinTableActivationResponse,
  type GeneratedJoinTableCandidate,
  type GeneratedJoinTableCandidateResponse,
  type GeneratedJoinTableCandidatesResponse,
  type GeneratedJoinTableMaintenanceResponse,
  type GeneratedJoinTableMutation
} from "./GeneratedJoinTableMaintenanceModel";

const MUTATION_UPLOAD_BATCH = 500;

export function GeneratedJoinTableMaintenance({ projectId, resourceId }: { projectId: string; resourceId: string }) {
  const i18n = useI18n();
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/generated-join-table`;
  const [snapshot, setSnapshot] = useState<GeneratedJoinTableMaintenanceResponse | null>(null);
  const [candidates, setCandidates] = useState<GeneratedJoinTableCandidate[]>([]);
  const [mutations, setMutations] = useState<GeneratedJoinTableMutation[]>([]);
  const [cursorHistory, setCursorHistory] = useState<Array<string | undefined>>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<GeneratedJoinTableActivationEvidenceResponse | null>(null);
  const readRequest = useRef<AbortController | null>(null);
  const beginRead = useCallback(() => {
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    setEvidence(null);
    return controller.signal;
  }, []);

  const load = useCallback(async (cursors: Array<string | undefined> = [undefined], index = 0) => {
    const signal = beginRead();
    setLoading(true);
    setNotice(null);
    try {
      const query = new URLSearchParams({ limit: "200" });
      const cursor = cursors[index];
      if (cursor) query.set("cursor", cursor);
      const [page, candidateResponse] = await Promise.all([
        apiGet<GeneratedJoinTableMaintenanceResponse>(`${endpoint}?${query}`, { signal }),
        apiGet<GeneratedJoinTableCandidatesResponse>(`${endpoint}/candidates`, { signal })
      ]);
      if (signal.aborted) return;
      setSnapshot(page);
      setCandidates(candidateResponse.candidates);
      setCursorHistory(cursors);
      setPageIndex(index);
    } catch (error) {
      if (signal.aborted) return;
      setNotice(error instanceof Error ? error.message : i18n.t("ontology.joinMaintenance.loadFailed"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [beginRead, endpoint, i18n]);

  useEffect(() => {
    void load();
    return () => readRequest.current?.abort();
  }, [load]);

  const mutationIssues = useMemo(() => generatedJoinTableMutationIssues(mutations), [mutations]);

  function addMutation(operation: GeneratedJoinTableMutation["operation"] = "upsert", fromValue = "", toValue = "") {
    setMutations((current) => [...current, { operation, fromValue, toValue }]);
  }

  function patchMutation(index: number, patch: Partial<GeneratedJoinTableMutation>) {
    setMutations((current) => current.map((mutation, mutationIndex) => (
      mutationIndex === index ? { ...mutation, ...patch } : mutation
    )));
  }

  function removeMutation(index: number) {
    setMutations((current) => current.filter((_, mutationIndex) => mutationIndex !== index));
  }

  async function requestApproval() {
    if (!snapshot || !mutations.length || mutationIssues.length) return;
    setSaving(true);
    setNotice(null);
    try {
      const created = await apiPost<GeneratedJoinTableCandidateResponse>(`${endpoint}/candidates`, {
        baseRevision: snapshot.revision
      });
      let mutationCount = 0;
      const normalized = normalizedGeneratedJoinTableMutations(mutations);
      for (let offset = 0; offset < normalized.length; offset += MUTATION_UPLOAD_BATCH) {
        const batch = normalized.slice(offset, offset + MUTATION_UPLOAD_BATCH);
        const appended = await apiPost<GeneratedJoinTableCandidateResponse>(
          `${endpoint}/candidates/${encodeURIComponent(created.candidate.candidateId)}/mutations`,
          { expectedMutationCount: mutationCount, mutations: batch }
        );
        mutationCount = appended.candidate.mutationCount;
      }
      const sealed = await apiPost<GeneratedJoinTableCandidateResponse>(
        `${endpoint}/candidates/${encodeURIComponent(created.candidate.candidateId)}/seal`,
        { expectedMutationCount: mutationCount }
      );
      setCandidates((current) => [sealed.candidate, ...current]);
      setMutations([]);
      setNotice(i18n.t("ontology.joinMaintenance.approvalRequested"));
    } catch (error) {
      setNotice(error instanceof ApiError && error.status === 409
        ? i18n.t("ontology.joinMaintenance.conflict")
        : error instanceof Error ? error.message : i18n.t("ontology.joinMaintenance.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function activate(candidate: GeneratedJoinTableCandidate) {
    if (!candidate.approvalId || mutations.length) return;
    const signal = beginRead();
    setActivating(candidate.approvalId);
    setNotice(null);
    try {
      const response = await apiPost<GeneratedJoinTableActivationResponse>(
        `${endpoint}/candidates/${encodeURIComponent(candidate.approvalId)}/activate`
      );
      if (signal.aborted) return;
      setSnapshot(response.maintenance);
      setCursorHistory([undefined]);
      setPageIndex(0);
      setMutations([]);
      setCandidates((current) => current.map((item) => item.candidateId === response.candidate.candidateId
        ? response.candidate : item));
      setNotice(response.materializationStatus === "refresh_pending"
        ? response.warnings?.join(" ") || i18n.t("ontology.joinMaintenance.activatedIndexPending")
        : i18n.t("ontology.joinMaintenance.activated"));
      const refreshed = await apiGet<GeneratedJoinTableCandidatesResponse>(`${endpoint}/candidates`, { signal }).catch(() => null);
      if (!signal.aborted && refreshed) setCandidates(refreshed.candidates);
    } catch (error) {
      if (signal.aborted) return;
      setNotice(error instanceof ApiError && error.status === 409
        ? i18n.t("ontology.joinMaintenance.conflict")
        : error instanceof Error ? error.message : i18n.t("ontology.joinMaintenance.activateFailed"));
    } finally {
      setActivating(null);
    }
  }

  async function loadEvidence(candidate: GeneratedJoinTableCandidate) {
    if (!candidate.approvalId) return;
    const signal = beginRead();
    setNotice(null);
    try {
      const result = await apiGet<GeneratedJoinTableActivationEvidenceResponse>(
        `${endpoint}/candidates/${encodeURIComponent(candidate.approvalId)}/evidence`, { signal }
      );
      if (!signal.aborted) setEvidence(result);
    } catch (error) {
      if (signal.aborted) return;
      setNotice(error instanceof Error ? error.message : i18n.t("ontology.joinMaintenance.evidenceFailed"));
    }
  }

  async function nextPage() {
    const cursor = snapshot?.page.nextCursor;
    if (!cursor) return;
    const nextIndex = pageIndex + 1;
    await load([...cursorHistory.slice(0, nextIndex), cursor], nextIndex);
  }

  async function previousPage() {
    if (pageIndex === 0) return;
    await load(cursorHistory, pageIndex - 1);
  }

  if (loading && !snapshot) return <section className="generated-join-maintenance link-detail-tab-card"><Spinner size={24} /></section>;
  if (!snapshot) return (
    <section className="generated-join-maintenance link-detail-tab-card">
      <Callout intent="danger">{notice}</Callout>
      <Button icon="refresh" text={i18n.t("ontology.joinMaintenance.retry")} onClick={() => void load()} />
    </section>
  );

  const [fromColumn, toColumn] = snapshot.contract.columns;
  const busy = loading || saving || activating !== null;
  return (
    <section aria-label={i18n.t("ontology.joinMaintenance.title")} className="generated-join-maintenance link-detail-tab-card">
      <header>
        <span><Icon icon="join-table" /><strong>{i18n.t("ontology.joinMaintenance.title")}</strong></span>
        <span className="generated-join-maintenance__status">
          <Tag intent={snapshot.quality.status === "failed" ? "danger" : "success"} minimal>{snapshot.quality.status}</Tag>
          <Tag minimal>{i18n.t("ontology.joinMaintenance.rowCount", { count: i18n.number(snapshot.quality.rowCount) })}</Tag>
          <Tag minimal>rev {i18n.number(snapshot.revision)}</Tag>
        </span>
      </header>
      <p>{i18n.t("ontology.joinMaintenance.description")}</p>
      {notice ? <Callout intent="primary">{notice}</Callout> : null}
      {snapshot.quality.issues.length ? (
        <Callout intent="danger" title={i18n.t("ontology.joinMaintenance.qualityIssues")}>
          <ul>{snapshot.quality.issues.map((issue, index) => <li key={`${issue.code}:${index}`}>{issue.message}</li>)}</ul>
        </Callout>
      ) : null}

      <div className="generated-join-maintenance__table-wrap">
        <table className="generated-join-maintenance__table">
          <thead><tr><th>{fromColumn}</th><th>{toColumn}</th><th>{i18n.t("detail.actionsMenu")}</th></tr></thead>
          <tbody>
            {snapshot.rows.map((row) => (
              <tr key={`${row[fromColumn]}\u0000${row[toColumn]}`}>
                <td><code>{row[fromColumn]}</code></td><td><code>{row[toColumn]}</code></td>
                <td><Button disabled={busy} icon="trash" minimal small onClick={() => addMutation("delete", row[fromColumn], row[toColumn])} /></td>
              </tr>
            ))}
            {!snapshot.rows.length ? <tr><td colSpan={3}>{i18n.t("ontology.joinMaintenance.noRows")}</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div className="generated-join-maintenance__toolbar">
        <Button aria-label={i18n.t("ontology.linkWizard.previous")} disabled={pageIndex === 0 || busy} icon="chevron-left" onClick={() => void previousPage()} />
        <Tag minimal>{pageIndex + 1}</Tag>
        <Button aria-label={i18n.t("ontology.linkWizard.next")} disabled={!snapshot.page.nextCursor || busy} icon="chevron-right" onClick={() => void nextPage()} />
        <Button disabled={busy} icon="refresh" text={i18n.t("ontology.joinMaintenance.reload")} onClick={() => void load()} />
        <Button disabled={busy} icon="add-row-bottom" text={i18n.t("ontology.joinMaintenance.addRow")} onClick={() => addMutation()} />
      </div>

      {mutations.length ? (
        <section className="generated-join-maintenance__history">
          <h3>{i18n.t("ontology.link.generated.pendingMutations", { count: mutations.length })}</h3>
          {mutationIssues.length ? <Callout intent="danger">{mutationIssues.map((issue) => issue.message).join(" ")}</Callout> : null}
          <div className="generated-join-maintenance__table-wrap">
            <table className="generated-join-maintenance__table">
              <thead><tr><th>{i18n.t("ontology.link.generated.operation")}</th><th>{fromColumn}</th><th>{toColumn}</th><th /></tr></thead>
              <tbody>{mutations.map((mutation, index) => (
                <tr key={index}>
                  <td><HTMLSelect disabled={busy} value={mutation.operation} onChange={(event) => patchMutation(index, { operation: event.currentTarget.value as GeneratedJoinTableMutation["operation"] })} options={["upsert", "delete"]} /></td>
                  <td><InputGroup disabled={busy} value={mutation.fromValue} onChange={(event) => patchMutation(index, { fromValue: event.currentTarget.value })} /></td>
                  <td><InputGroup disabled={busy} value={mutation.toValue} onChange={(event) => patchMutation(index, { toValue: event.currentTarget.value })} /></td>
                  <td><Button disabled={busy} icon="cross" minimal onClick={() => removeMutation(index)} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Button intent="primary" loading={saving} disabled={busy || Boolean(mutationIssues.length)} text={i18n.t("ontology.joinMaintenance.requestApproval")} onClick={() => void requestApproval()} />
        </section>
      ) : null}

      <section className="generated-join-maintenance__history">
        <h3>{i18n.t("ontology.joinMaintenance.candidates")}</h3>
        <ul>{candidates.map((candidate) => (
          <li key={candidate.candidateId}>
            <Icon icon={candidate.activationStatus === "activated" ? "tick-circle" : "endorsed"} />
            <span><strong>{candidate.activationStatus}</strong><small>{candidate.candidateId}</small></span>
            <span>{i18n.t("ontology.joinMaintenance.candidateRows", { count: i18n.number(candidate.mutationCount) })}</span>
            {candidate.activationStatus === "ready" ? <Button disabled={busy || mutations.length > 0} intent="primary" minimal small loading={activating === candidate.approvalId} text={i18n.t("ontology.joinMaintenance.activate")} onClick={() => void activate(candidate)} /> : null}
            {["activated", "superseded"].includes(candidate.activationStatus) ? <Button disabled={busy} minimal small text={i18n.t("ontology.joinMaintenance.viewEvidence")} onClick={() => void loadEvidence(candidate)} /> : null}
          </li>
        ))}</ul>
      </section>
      {evidence ? (
        <Callout intent={evidence.status === "invalid" ? "danger" : "success"} title={i18n.t(
          evidence.status === "invalid" ? "ontology.joinMaintenance.evidence.invalid"
            : evidence.current ? "ontology.joinMaintenance.evidence.verified" : "ontology.joinMaintenance.evidence.superseded"
        )}>
          {evidence.checks.map((check) => <div key={check.code}>{check.status}: {check.message}</div>)}
        </Callout>
      ) : null}
    </section>
  );
}
