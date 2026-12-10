import { Button, Dialog, DialogBody, NonIdealState, Spinner } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { loadAgentCadDrawingPreview, loadAgentCadDrawingSource, type AgentCadDrawing } from "../services/agentCadPreview";
import { AgentRunCadPreview } from "./AgentRunCadPreview";
import type { CadPreviewArtifact } from "./AgentRunToolResultModel";
import "./AgentCadPreviewTool.css";

type PreviewState = {
  key: string;
  source?: AgentCadDrawing;
  preview?: CadPreviewArtifact;
  empty?: boolean;
  error?: string;
};

export function AgentCadPreviewTool({ binding, toolName, source, conversationId, resultIds = [] }: {
  binding: RuntimeAgentResourceBinding | null;
  toolName: string;
  source?: AgentCadDrawing | null;
  conversationId?: string;
  resultIds?: readonly string[];
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PreviewState | null>(null);
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([binding?.projectId, binding?.resourceId, conversationId,
    source?.sessionId, source?.id, source?.sourceSha256, resultIds]);
  const hasCandidate = Boolean(source || resultIds.length);
  const current = state?.key === key ? state : null;

  useEffect(() => {
    setState(null);
    if (!open || !binding || !hasCandidate) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    let active = true;
    void (async () => {
      const selected = source ?? await loadAgentCadDrawingSource(binding, resultIds, controller.signal);
      if (!active) return;
      if (!selected) {
        setState({ key, empty: true });
        return;
      }
      setState({ key, source: selected });
      const preview = selected.preview ?? await loadAgentCadDrawingPreview(binding, toolName, selected, controller.signal);
      if (active) setState({ key, source: selected, preview });
    })().catch(reason => {
      if (active) setState({ key, error: controller.signal.aborted
        ? i18n.t("agentStudio.toolResultLoadFailed")
        : reason instanceof Error ? reason.message : String(reason) });
    }).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [open, key, toolName, retry]);

  return <>
    <Button small icon="draw" text={i18n.t("agentStudio.cadPreview.title")} disabled={!binding} onClick={() => setOpen(true)} />
    <Dialog className="agent-cad-preview-tool" icon="draw" isOpen={open} onClose={() => setOpen(false)}
      title={source?.name ?? current?.source?.name ?? i18n.t("agentStudio.cadPreview.title")}>
      <DialogBody className="agent-cad-preview-tool__body">
        <main className="agent-cad-preview-tool__main" style={{ height: "100%" }}>
          {!hasCandidate || current?.empty ? <NonIdealState icon="draw" title={i18n.t("agentStudio.cadPreview.empty")} />
            : current?.error ? <NonIdealState icon="error" title={current.error} action={<Button icon="refresh"
              text={i18n.t("agentStudio.runtimeSessionRetry")} onClick={() => setRetry(value => value + 1)} />} />
              : current?.preview ? <AgentRunCadPreview key={key} preview={current.preview} embedded showOverview />
                : <NonIdealState icon={<Spinner size={32} />} title={i18n.t("agentStudio.cadViewer.loading")} />}
        </main>
      </DialogBody>
    </Dialog>
  </>;
}
