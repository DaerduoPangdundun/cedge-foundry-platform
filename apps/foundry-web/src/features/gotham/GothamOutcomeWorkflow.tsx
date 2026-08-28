import {
  Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter,
  FormGroup, HTMLSelect, InputGroup, Spinner, Tag, TextArea
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  WriteDecisionReviewAssessment, WriteDecisionReviewRequest,
  WriteOutcomeEvidenceSourceCandidate, WriteOutcomeEvidenceSourceCatalogResponse,
  WriteOutcomeObservationRequest, WriteOutcomeObservationSourceKind, WriteProposalLifecycleReadinessResponse, WriteProposalRecord
} from "#shared/actions";
import type { PlatformApplicationSummary } from "#shared/applications";
import { useI18n } from "../../i18n/context";
import {
  loadGothamOutcomeEvidenceSources,
  recordGothamProposalOutcome,
  reviewGothamProposalDecision
} from "./services/gothamDecisionClient";

type OutcomeMetricValueType = "number" | "string" | "boolean";
export interface OutcomeMetricDraft { metricId: string; semantics: string; value: string; valueType: OutcomeMetricValueType; unit: string }
export interface OutcomeObservationDraft {
  observedAt: string; measurementBasis: string; sourceKind: WriteOutcomeObservationSourceKind;
  sourceId: string; sourceVersion: string; evidenceDigest: string; supersedesObservationId: string;
  verificationMode: "signer_attested" | "request_platform_verification";
  signerAttested: boolean; metrics: OutcomeMetricDraft[];
}
export interface DecisionReviewDraft {
  observationIds: string[]; assessment: WriteDecisionReviewAssessment; findings: string; rationale: string;
}

const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/;

export function outcomeObservationRequestFromDraft(draft: OutcomeObservationDraft): WriteOutcomeObservationRequest {
  if (draft.verificationMode === "signer_attested" && !draft.signerAttested) throw new Error("signer_attestation_required");
  if (draft.verificationMode === "request_platform_verification" && draft.sourceKind === "external_record") throw new Error("external_platform_verification_unavailable");
  const observedAt = new Date(draft.observedAt);
  if (Number.isNaN(observedAt.getTime())) throw new Error("observed_at_invalid");
  if (!draft.measurementBasis.trim()) throw new Error("measurement_basis_required");
  if (!draft.sourceId.trim() || !draft.sourceVersion.trim()) throw new Error("source_identity_required");
  const evidenceDigest = draft.evidenceDigest.trim().toLowerCase();
  if (!SHA256_DIGEST.test(evidenceDigest)) throw new Error("evidence_digest_invalid");
  if (!draft.metrics.length) throw new Error("metric_required");
  const metrics = draft.metrics.map((metric) => {
    if (!metric.metricId.trim() || !metric.semantics.trim() || !metric.value.trim()) throw new Error("metric_incomplete");
    let value: string | number | boolean = metric.value.trim();
    if (metric.valueType === "number") {
      value = Number(metric.value);
      if (!Number.isFinite(value)) throw new Error("metric_number_invalid");
    } else if (metric.valueType === "boolean") {
      if (value !== "true" && value !== "false") throw new Error("metric_boolean_invalid");
      value = value === "true";
    }
    return { metricId: metric.metricId.trim(), semantics: metric.semantics.trim(), value, ...(metric.unit.trim() ? { unit: metric.unit.trim() } : {}) };
  });
  if (new Set(metrics.map((metric) => metric.metricId)).size !== metrics.length) throw new Error("metric_duplicate");
  return {
    observedAt: observedAt.toISOString(), measurementBasis: draft.measurementBasis.trim(),
    source: { kind: draft.sourceKind, sourceId: draft.sourceId.trim(), sourceVersion: draft.sourceVersion.trim(), evidenceDigest, verification: draft.verificationMode },
    metrics, ...(draft.supersedesObservationId ? { supersedesObservationId: draft.supersedesObservationId } : {})
  };
}

export function decisionReviewRequestFromDraft(draft: DecisionReviewDraft): WriteDecisionReviewRequest {
  const observationIds = [...new Set(draft.observationIds.map((value) => value.trim()).filter(Boolean))];
  const findings = draft.findings.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  if (!observationIds.length) throw new Error("review_observation_required");
  if (!findings.length) throw new Error("review_finding_required");
  if (!draft.rationale.trim()) throw new Error("review_rationale_required");
  return { observationIds, assessment: draft.assessment, findings, rationale: draft.rationale.trim() };
}

function emptyMetric(): OutcomeMetricDraft { return { metricId: "", semantics: "", value: "", valueType: "number", unit: "" }; }
function initialObservationDraft(): OutcomeObservationDraft {
  const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return { observedAt: now.toISOString().slice(0, 16), measurementBasis: "", sourceKind: "ontology_object_version", sourceId: "", sourceVersion: "", evidenceDigest: "sha256:", supersedesObservationId: "", verificationMode: "signer_attested", signerAttested: false, metrics: [emptyMetric()] };
}

export function applyOutcomeEvidenceCandidate(
  draft: OutcomeObservationDraft,
  candidate: WriteOutcomeEvidenceSourceCandidate
): OutcomeObservationDraft {
  return {
    ...draft,
    sourceKind: candidate.kind,
    sourceId: candidate.sourceId,
    sourceVersion: candidate.sourceVersion,
    evidenceDigest: candidate.evidenceDigest,
    verificationMode: "request_platform_verification",
    signerAttested: false
  };
}

export function GothamOutcomeWorkflow({ application, lifecycleReadiness, proposal, onUpdated }: {
  application: PlatformApplicationSummary;
  lifecycleReadiness?: WriteProposalLifecycleReadinessResponse;
  proposal: WriteProposalRecord;
  onUpdated: (proposal: WriteProposalRecord) => void;
}) {
  const i18n = useI18n();
  const [observationOpen, setObservationOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [observationDraft, setObservationDraft] = useState<OutcomeObservationDraft>(initialObservationDraft);
  const [reviewDraft, setReviewDraft] = useState<DecisionReviewDraft>({ observationIds: proposal.outcomeObservations?.map((item) => item.observationId) ?? [], assessment: "inconclusive", findings: "", rationale: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sourceQuery, setSourceQuery] = useState("");
  const [sourceLookupQuery, setSourceLookupQuery] = useState("");
  const [sourceCatalog, setSourceCatalog] = useState<WriteOutcomeEvidenceSourceCatalogResponse | null>(null);
  const [sourceCatalogLoading, setSourceCatalogLoading] = useState(false);
  useEffect(() => {
    if (!observationOpen || observationDraft.sourceKind === "external_record") {
      setSourceCatalog(null);
      setSourceCatalogLoading(false);
      return;
    }
    const controller = new AbortController();
    setSourceCatalogLoading(true);
    setError("");
    void loadGothamOutcomeEvidenceSources(
      application,
      proposal.proposalId,
      observationDraft.sourceKind,
      sourceLookupQuery,
      controller.signal
    ).then((response) => {
      if (!controller.signal.aborted) setSourceCatalog(response);
    }).catch((caught) => {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : i18n.t("gotham.outcome.sourceCatalogError"));
    }).finally(() => {
      if (!controller.signal.aborted) setSourceCatalogLoading(false);
    });
    return () => controller.abort();
  }, [application, i18n, observationDraft.sourceKind, observationOpen, proposal.proposalId, sourceLookupQuery]);
  if (!proposal.shadowExecution) return null;

  const submitObservation = async () => {
    setPending(true); setError("");
    try {
      const response = await recordGothamProposalOutcome(application, proposal.proposalId, outcomeObservationRequestFromDraft(observationDraft));
      onUpdated(response.proposal); setObservationOpen(false); setObservationDraft(initialObservationDraft());
    } catch (caught) { setError(caught instanceof Error ? caught.message : i18n.t("gotham.outcome.submitError")); }
    finally { setPending(false); }
  };
  const submitReview = async () => {
    setPending(true); setError("");
    try {
      const response = await reviewGothamProposalDecision(application, proposal.proposalId, decisionReviewRequestFromDraft(reviewDraft));
      onUpdated(response.proposal); setReviewOpen(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : i18n.t("gotham.review.submitError")); }
    finally { setPending(false); }
  };
  const updateMetric = (index: number, patch: Partial<OutcomeMetricDraft>) => setObservationDraft((current) => ({ ...current, metrics: current.metrics.map((metric, metricIndex) => metricIndex === index ? { ...metric, ...patch } : metric) }));

  return <div className="gotham-outcome-workflow">
    <div className="gotham-outcome-workflow__actions">
      <Button disabled={lifecycleReadiness?.stages.actualOutcome.canAct !== true} icon="add" onClick={() => { setError(""); setObservationOpen(true); }} small text={i18n.t("gotham.outcome.record")} />
      <Button disabled={lifecycleReadiness?.stages.decisionReview.canAct !== true} icon="endorsed" onClick={() => { setError(""); setReviewDraft((current) => ({ ...current, observationIds: proposal.outcomeObservations?.map((item) => item.observationId) ?? [] })); setReviewOpen(true); }} small text={i18n.t("gotham.review.create")} />
    </div>
    {lifecycleReadiness?.stages.actualOutcome.status === "blocked" ? <Callout compact intent="warning">
      {lifecycleReadiness.stages.actualOutcome.checks.filter((check) => check.status === "blocked").map((check) => check.message).join(" ")}
    </Callout> : null}
    {proposal.outcomeObservations?.length && lifecycleReadiness?.stages.decisionReview.status === "blocked" ? <Callout compact intent="warning">
      {lifecycleReadiness.stages.decisionReview.checks.filter((check) => check.status === "blocked").map((check) => check.message).join(" ")}
    </Callout> : null}
    {proposal.outcomeObservations?.length ? <div className="gotham-outcome-workflow__records">{proposal.outcomeObservations.map((item) => <Tag key={item.observationId} minimal title={item.source.sourceId}>{item.observationId} · {item.recordedBy}</Tag>)}</div> : null}

    <Dialog isOpen={observationOpen} onClose={() => !pending && setObservationOpen(false)} title={i18n.t("gotham.outcome.dialogTitle")}>
      <DialogBody className="gotham-outcome-dialog">
        <Callout intent="warning" icon="warning-sign" title={i18n.t("gotham.outcome.truthTitle")}>{i18n.t("gotham.proposalOutcomeAuthoritativeOnly")}</Callout>
        <div className="gotham-outcome-dialog__grid">
          <FormGroup label={i18n.t("gotham.outcome.observedAt")}><InputGroup type="datetime-local" value={observationDraft.observedAt} onChange={(event) => setObservationDraft({ ...observationDraft, observedAt: event.target.value })} /></FormGroup>
          <FormGroup label={i18n.t("gotham.outcome.sourceKind")}><HTMLSelect fill value={observationDraft.sourceKind} onChange={(event) => { const sourceKind = event.target.value as WriteOutcomeObservationSourceKind; setSourceQuery(""); setSourceLookupQuery(""); setObservationDraft({ ...observationDraft, sourceKind, sourceId: "", sourceVersion: "", evidenceDigest: "sha256:", signerAttested: false, ...(sourceKind === "external_record" ? { verificationMode: "signer_attested" as const } : {}) }); }}><option value="ontology_object_version">ontology_object_version</option><option value="dataset_release">dataset_release</option><option value="external_record">external_record</option></HTMLSelect></FormGroup>
          <FormGroup label={i18n.t("gotham.outcome.verificationMode")}><HTMLSelect fill value={observationDraft.verificationMode} onChange={(event) => setObservationDraft({ ...observationDraft, verificationMode: event.target.value as OutcomeObservationDraft["verificationMode"] })}><option value="signer_attested">{i18n.t("gotham.outcome.signerAttested")}</option>{observationDraft.sourceKind !== "external_record" ? <option value="request_platform_verification">{i18n.t("gotham.outcome.requestPlatformVerification")}</option> : null}</HTMLSelect></FormGroup>
          {observationDraft.sourceKind === "external_record" ? <>
            <FormGroup label={i18n.t("gotham.outcome.sourceId")}><InputGroup value={observationDraft.sourceId} onChange={(event) => setObservationDraft({ ...observationDraft, sourceId: event.target.value })} /></FormGroup>
            <FormGroup label={i18n.t("gotham.outcome.sourceVersion")}><InputGroup value={observationDraft.sourceVersion} onChange={(event) => setObservationDraft({ ...observationDraft, sourceVersion: event.target.value })} /></FormGroup>
          </> : <FormGroup className="gotham-outcome-dialog__source-picker" label={i18n.t("gotham.outcome.sourcePicker")}>
            <InputGroup
              leftIcon="search"
              placeholder={i18n.t("gotham.outcome.sourceSearch")}
              value={sourceQuery}
              onChange={(event) => setSourceQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") setSourceLookupQuery(sourceQuery.trim()); }}
              rightElement={<Button icon="refresh" minimal onClick={() => setSourceLookupQuery(sourceQuery.trim())} />}
            />
            {sourceCatalogLoading ? <Spinner size={18} /> : <HTMLSelect
              fill
              value={observationDraft.sourceId && observationDraft.sourceVersion ? `${observationDraft.sourceId}\u0000${observationDraft.sourceVersion}` : ""}
              onChange={(event) => {
                const candidate = sourceCatalog?.candidates.find((item) => `${item.sourceId}\u0000${item.sourceVersion}` === event.target.value);
                if (candidate) setObservationDraft(applyOutcomeEvidenceCandidate(observationDraft, candidate));
              }}
            >
              <option value="">{i18n.t("gotham.outcome.sourceSelect")}</option>
              {sourceCatalog?.candidates.map((candidate) => <option key={`${candidate.sourceId}:${candidate.sourceVersion}`} value={`${candidate.sourceId}\u0000${candidate.sourceVersion}`}>{candidate.label} · {candidate.description}</option>)}
            </HTMLSelect>}
          </FormGroup>}
        </div>
        {observationDraft.sourceKind !== "external_record" && observationDraft.sourceId ? <Callout icon="database" intent="primary" title={i18n.t("gotham.outcome.selectedSource")}>
          <code>{observationDraft.sourceId}</code><br /><code>{observationDraft.sourceVersion}</code>
        </Callout> : null}
        {sourceCatalog?.diagnostics.length ? <Callout icon="info-sign">{sourceCatalog.diagnostics.join(" ")}</Callout> : null}
        <FormGroup label={i18n.t("gotham.outcome.evidenceDigest")} helperText="sha256:…"><InputGroup readOnly={observationDraft.sourceKind !== "external_record"} value={observationDraft.evidenceDigest} onChange={(event) => setObservationDraft({ ...observationDraft, evidenceDigest: event.target.value })} /></FormGroup>
        <FormGroup label={i18n.t("gotham.outcome.measurementBasis")}><TextArea fill value={observationDraft.measurementBasis} onChange={(event) => setObservationDraft({ ...observationDraft, measurementBasis: event.target.value })} /></FormGroup>
        {proposal.outcomeObservations?.length ? <FormGroup label={i18n.t("gotham.outcome.supersedes")}><HTMLSelect fill value={observationDraft.supersedesObservationId} onChange={(event) => setObservationDraft({ ...observationDraft, supersedesObservationId: event.target.value })}><option value="">—</option>{proposal.outcomeObservations.map((item) => <option key={item.observationId} value={item.observationId}>{item.observationId}</option>)}</HTMLSelect></FormGroup> : null}
        <h4>{i18n.t("gotham.outcome.metrics")}</h4>
        {observationDraft.metrics.map((metric, index) => <div className="gotham-outcome-dialog__metric" key={index}>
          <InputGroup placeholder={i18n.t("gotham.outcome.metricId")} value={metric.metricId} onChange={(event) => updateMetric(index, { metricId: event.target.value })} />
          <InputGroup placeholder={i18n.t("gotham.outcome.metricSemantics")} value={metric.semantics} onChange={(event) => updateMetric(index, { semantics: event.target.value })} />
          <HTMLSelect value={metric.valueType} onChange={(event) => updateMetric(index, { valueType: event.target.value as OutcomeMetricValueType })}><option value="number">number</option><option value="string">string</option><option value="boolean">boolean</option></HTMLSelect>
          <InputGroup placeholder={i18n.t("gotham.outcome.metricValue")} value={metric.value} onChange={(event) => updateMetric(index, { value: event.target.value })} />
          <InputGroup placeholder={i18n.t("gotham.outcome.metricUnit")} value={metric.unit} onChange={(event) => updateMetric(index, { unit: event.target.value })} />
          <Button disabled={observationDraft.metrics.length === 1} icon="trash" minimal onClick={() => setObservationDraft({ ...observationDraft, metrics: observationDraft.metrics.filter((_, metricIndex) => metricIndex !== index) })} />
        </div>)}
        <Button icon="add" minimal onClick={() => setObservationDraft({ ...observationDraft, metrics: [...observationDraft.metrics, emptyMetric()] })} text={i18n.t("gotham.outcome.addMetric")} />
        {observationDraft.verificationMode === "signer_attested" ? <Checkbox checked={observationDraft.signerAttested} label={i18n.t("gotham.outcome.attestation")} onChange={(event) => setObservationDraft({ ...observationDraft, signerAttested: event.currentTarget.checked })} /> : <Callout icon="endorsed" intent="primary">{i18n.t("gotham.outcome.platformVerificationDescription")}</Callout>}
        {error ? <Callout intent="danger">{error}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<><Button disabled={pending} onClick={() => setObservationOpen(false)} text={i18n.t("common.cancel")} /><Button intent="primary" loading={pending} onClick={() => void submitObservation()} text={i18n.t("gotham.outcome.submit")} /></>} />
    </Dialog>

    <Dialog isOpen={reviewOpen} onClose={() => !pending && setReviewOpen(false)} title={i18n.t("gotham.review.dialogTitle")}>
      <DialogBody className="gotham-outcome-dialog">
        <Callout icon="people" intent="primary" title={i18n.t("gotham.review.independentTitle")}>{i18n.t("gotham.review.independentDescription")}</Callout>
        <FormGroup label={i18n.t("gotham.review.observations")}>{proposal.outcomeObservations?.map((observation) => <Checkbox checked={reviewDraft.observationIds.includes(observation.observationId)} key={observation.observationId} label={`${observation.observationId} · ${observation.recordedBy}`} onChange={(event) => setReviewDraft({ ...reviewDraft, observationIds: event.currentTarget.checked ? [...reviewDraft.observationIds, observation.observationId] : reviewDraft.observationIds.filter((id) => id !== observation.observationId) })} />)}</FormGroup>
        <FormGroup label={i18n.t("gotham.review.assessment")}><HTMLSelect fill value={reviewDraft.assessment} onChange={(event) => setReviewDraft({ ...reviewDraft, assessment: event.target.value as WriteDecisionReviewAssessment })}><option value="confirmed">confirmed</option><option value="partially_confirmed">partially_confirmed</option><option value="not_confirmed">not_confirmed</option><option value="inconclusive">inconclusive</option></HTMLSelect></FormGroup>
        <FormGroup label={i18n.t("gotham.review.findings")} helperText={i18n.t("gotham.review.findingsHelp")}><TextArea fill value={reviewDraft.findings} onChange={(event) => setReviewDraft({ ...reviewDraft, findings: event.target.value })} /></FormGroup>
        <FormGroup label={i18n.t("gotham.review.rationale")}><TextArea fill value={reviewDraft.rationale} onChange={(event) => setReviewDraft({ ...reviewDraft, rationale: event.target.value })} /></FormGroup>
        {error ? <Callout intent="danger">{error}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={<><Button disabled={pending} onClick={() => setReviewOpen(false)} text={i18n.t("common.cancel")} /><Button intent="primary" loading={pending} onClick={() => void submitReview()} text={i18n.t("gotham.review.submit")} /></>} />
    </Dialog>
  </div>;
}
