import { Button, Callout, Card, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/context";
import type { GothamSimulationOptionProjection } from "./GothamSimulationLaunch";
import {
  restoreGothamDecisionExplanation,
  runGothamDecisionExplanation,
  type GothamDecisionExplanationCitation,
  type GothamDecisionExplanationClaim,
  type GothamDecisionExplanationResult
} from "./services/gothamDecisionExplanationClient";
import type {
  GothamSimulationLaunchResult,
  GothamSimulationLaunchTemplate
} from "./services/gothamSimulationLaunchClient";

type ExplanationState =
  | { status: "restoring" }
  | { status: "idle" }
  | { status: "running" }
  | { status: "complete"; result: GothamDecisionExplanationResult }
  | { status: "error"; message: string };

export function GothamDecisionExplanation({
  template,
  result,
  options,
  onOpenReplay
}: {
  template: GothamSimulationLaunchTemplate;
  result: GothamSimulationLaunchResult;
  options: readonly GothamSimulationOptionProjection[];
  onOpenReplay: (runId: string) => void;
}) {
  const i18n = useI18n();
  const [state, setState] = useState<ExplanationState>({ status: "restoring" });
  const [selectedCitation, setSelectedCitation] = useState<GothamDecisionExplanationCitation | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "restoring" });
    void restoreGothamDecisionExplanation(template, result, options, controller.signal)
      .then((restored) => {
        if (!controller.signal.aborted) setState(restored ? { status: "complete", result: restored } : { status: "idle" });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: "error", message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [template.explanation?.agentId, template.provenance.sha256, result.run.runId, result.proposal?.proposalId]);

  if (!template.explanation) return null;

  async function generate() {
    setState({ status: "running" });
    setSelectedCitation(null);
    try {
      setState({ status: "complete", result: await runGothamDecisionExplanation(template, result, options) });
    } catch (error) {
      setState({ status: "error", message: errorMessage(error) });
    }
  }

  return (
    <section className="gotham-decision-explanation" aria-label={i18n.t("gotham.decisionExplanationTitle")}>
      <header>
        <div><h4>{i18n.t("gotham.decisionExplanationTitle")}</h4><p>{i18n.t("gotham.decisionExplanationDescription")}</p></div>
        <div className="gotham-simulation-result__tags">
          <Tag icon="predictive-analysis" intent="primary" minimal>{i18n.t("gotham.decisionExplanationAi")}</Tag>
          <Tag icon="shield" intent="warning" minimal>{i18n.t("gotham.decisionExplanationNotEvidence")}</Tag>
        </div>
      </header>
      <Callout compact icon="info-sign" intent="warning">{i18n.t("gotham.decisionExplanationTruthBoundary")}</Callout>
      {state.status === "restoring" ? (
        <div className="gotham-simulation-launch__loading"><Spinner size={16} />{i18n.t("gotham.decisionExplanationRestoring")}</div>
      ) : state.status === "idle" ? (
        <Button icon="predictive-analysis" intent="primary" onClick={() => { void generate(); }} text={i18n.t("gotham.decisionExplanationGenerate")} />
      ) : state.status === "running" ? (
        <Button icon="predictive-analysis" intent="primary" loading text={i18n.t("gotham.decisionExplanationGenerating")} />
      ) : state.status === "error" ? (
        <Callout intent="danger" title={i18n.t("gotham.decisionExplanationFailed")}>
          <p>{state.message}</p>
          <Button icon="refresh" onClick={() => { void generate(); }} small text={i18n.t("gotham.decisionExplanationRetry")} />
        </Callout>
      ) : (
        <ExplanationDocument
          explanation={state.result}
          onOpenReplay={onOpenReplay}
          onSelectCitation={setSelectedCitation}
          selectedCitation={selectedCitation}
        />
      )}
    </section>
  );
}

function ExplanationDocument({
  explanation,
  onOpenReplay,
  onSelectCitation,
  selectedCitation
}: {
  explanation: GothamDecisionExplanationResult;
  onOpenReplay: (runId: string) => void;
  onSelectCitation: (citation: GothamDecisionExplanationCitation | null) => void;
  selectedCitation: GothamDecisionExplanationCitation | null;
}) {
  const i18n = useI18n();
  const citations = new Map(explanation.citations.map((citation) => [citation.id, citation]));
  return (
    <Card className="gotham-decision-explanation__document" compact>
      <h5>{explanation.document.headline}</h5>
      <p>{explanation.document.summary}</p>
      <ClaimGroup citations={citations} claims={explanation.document.findings} label={i18n.t("gotham.decisionExplanationFindings")} onSelectCitation={onSelectCitation} />
      <ClaimGroup citations={citations} claims={explanation.document.assumptions} label={i18n.t("gotham.decisionExplanationAssumptions")} onSelectCitation={onSelectCitation} />
      <ClaimGroup citations={citations} claims={explanation.document.uncertainties} label={i18n.t("gotham.decisionExplanationUncertainties")} onSelectCitation={onSelectCitation} />
      <Callout compact icon="endorsed" intent="primary" title={i18n.t("gotham.decisionExplanationRecommendation")}>
        <Claim citations={citations} claim={explanation.document.recommendation} onSelectCitation={onSelectCitation} />
      </Callout>
      <div className="gotham-decision-explanation__citations" aria-label={i18n.t("gotham.decisionExplanationCitations")}>
        {explanation.citations.map((citation) => (
          <Button
            active={selectedCitation?.id === citation.id}
            key={citation.id}
            minimal
            onClick={() => onSelectCitation(selectedCitation?.id === citation.id ? null : citation)}
            small
            text={`${citation.id} · ${citation.label}`}
          />
        ))}
      </div>
      {selectedCitation ? (
        <Callout compact icon="link" intent="none" title={`${selectedCitation.id} · ${selectedCitation.label}`}>
          <code>{selectedCitation.reference}</code>
          {selectedCitation.digest ? <small>{selectedCitation.digest}</small> : null}
          {selectedCitation.kind === "simulation_run" || selectedCitation.kind === "baseline_run" ? (
            <Button icon="history" minimal onClick={() => onOpenReplay(selectedCitation.reference)} small text={i18n.t("gotham.simulationResultOpenReplay")} />
          ) : null}
        </Callout>
      ) : null}
      <footer>
        <Tag icon="history" minimal>{explanation.run.runId}</Tag>
        <Tag minimal>{explanation.run.llm.model}</Tag>
        <Tag icon="saved" intent="success" minimal>{i18n.t("gotham.decisionExplanationPersisted")}</Tag>
        <small>sha256:{explanation.contextDigest}</small>
      </footer>
    </Card>
  );
}

function ClaimGroup({
  citations,
  claims,
  label,
  onSelectCitation
}: {
  citations: ReadonlyMap<string, GothamDecisionExplanationCitation>;
  claims: readonly GothamDecisionExplanationClaim[];
  label: string;
  onSelectCitation: (citation: GothamDecisionExplanationCitation) => void;
}) {
  return (
    <section className="gotham-decision-explanation__claims">
      <strong>{label}</strong>
      <ul>{claims.map((claim, index) => <li key={`${label}:${index}`}><Claim citations={citations} claim={claim} onSelectCitation={onSelectCitation} /></li>)}</ul>
    </section>
  );
}

function Claim({
  citations,
  claim,
  onSelectCitation
}: {
  citations: ReadonlyMap<string, GothamDecisionExplanationCitation>;
  claim: GothamDecisionExplanationClaim;
  onSelectCitation: (citation: GothamDecisionExplanationCitation) => void;
}) {
  return (
    <>
      <span>{claim.statement}</span>
      {claim.citationIds.map((id) => {
        const citation = citations.get(id);
        return citation ? <Button key={id} minimal onClick={() => onSelectCitation(citation)} small text={`[${id}]`} /> : null;
      })}
    </>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
