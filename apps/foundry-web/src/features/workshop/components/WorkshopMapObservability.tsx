import { Button, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  navigateToPlatformAssetNode,
  platformAssetNodeTargetPath
} from "../../../shared/platform-asset-navigation";
import {
  loadWorkshopRuntimeSceneSourceLineage,
  type WorkshopRuntimeSceneSourceLineage
} from "../clients/workshopRuntimeSceneLineageClient";
import {
  workshopRuntimeSceneSourceEvidence,
  workshopRuntimeSceneSourceEvidenceFileName,
  type WorkshopRuntimeSceneSourceDiagnostic,
  type WorkshopRuntimeSceneTemporalSummary
} from "../model/externalRuntimeObjectSet";

type SourceLineageState =
  | { status: "loading" }
  | { status: "ready"; response: WorkshopRuntimeSceneSourceLineage }
  | { status: "error"; message: string };

export function WorkshopMapObservability({
  hiddenObjectCount,
  lineCount,
  objectCount,
  onSourceOpen,
  sourceLineageProjectId,
  sources,
  spatialObjectCount,
  temporal,
  visibleLineCount
}: {
  hiddenObjectCount: number;
  lineCount: number;
  objectCount: number;
  onSourceOpen?: (source: WorkshopRuntimeSceneSourceDiagnostic) => void;
  sourceLineageProjectId?: string;
  sources?: WorkshopRuntimeSceneSourceDiagnostic[];
  spatialObjectCount: number;
  temporal: WorkshopRuntimeSceneTemporalSummary;
  visibleLineCount: number;
}) {
  const i18n = useI18n();
  const [sourceDetailsOpen, setSourceDetailsOpen] = useState(false);
  const [copiedSourceKey, setCopiedSourceKey] = useState<string | null>(null);
  const [openLineageSourceKey, setOpenLineageSourceKey] = useState<string | null>(null);
  const [sourceLineageByKey, setSourceLineageByKey] = useState<Record<string, SourceLineageState>>({});
  const lineageControllersRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => () => {
    lineageControllersRef.current.forEach((controller) => controller.abort());
    lineageControllersRef.current.clear();
  }, []);

  async function copySourceEvidence(source: WorkshopRuntimeSceneSourceDiagnostic) {
    const evidence = JSON.stringify(workshopRuntimeSceneSourceEvidence(source, temporal), null, 2);
    try {
      await navigator.clipboard.writeText(evidence);
      setCopiedSourceKey(runtimeSceneSourceKey(source));
    } catch {
      setCopiedSourceKey(null);
    }
  }

  function downloadSourceEvidence(source: WorkshopRuntimeSceneSourceDiagnostic) {
    const evidence = JSON.stringify(workshopRuntimeSceneSourceEvidence(source, temporal), null, 2);
    const url = URL.createObjectURL(new Blob([evidence], { type: "application/json;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = workshopRuntimeSceneSourceEvidenceFileName(source);
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function toggleSourceLineage(source: WorkshopRuntimeSceneSourceDiagnostic) {
    if (!sourceLineageProjectId) return;
    const key = runtimeSceneSourceKey(source);
    if (openLineageSourceKey === key) {
      setOpenLineageSourceKey(null);
      return;
    }
    setOpenLineageSourceKey(key);
    if (sourceLineageByKey[key]?.status === "ready" || sourceLineageByKey[key]?.status === "loading") return;
    const controller = new AbortController();
    lineageControllersRef.current.get(key)?.abort();
    lineageControllersRef.current.set(key, controller);
    setSourceLineageByKey((current) => ({ ...current, [key]: { status: "loading" } }));
    void loadWorkshopRuntimeSceneSourceLineage(source, sourceLineageProjectId, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setSourceLineageByKey((current) => ({ ...current, [key]: { status: "ready", response } }));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setSourceLineageByKey((current) => ({
          ...current,
          [key]: { status: "error", message: error instanceof Error ? error.message : String(error) }
        }));
      })
      .finally(() => lineageControllersRef.current.delete(key));
  }

  return (
    <aside
      className="workshop-map-observability"
      aria-label={i18n.t("workshop.map.sceneSummary")}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <header>
        <strong>{i18n.t("workshop.map.sceneSummary")}</strong>
        <span>
          <Tag intent={temporal.coverage === "available" ? "success" : temporal.coverage === "partial" ? "warning" : "danger"} minimal>
            {i18n.status(temporal.coverage)}
          </Tag>
          {sources?.length ? (
            <Button
              aria-expanded={sourceDetailsOpen}
              aria-label={i18n.t("workshop.map.sourceDetails")}
              icon={sourceDetailsOpen ? "chevron-down" : "chevron-right"}
              minimal
              small
              onClick={() => setSourceDetailsOpen((current) => !current)}
            />
          ) : null}
        </span>
      </header>
      <time dateTime={temporal.requestedAt}>{new Date(temporal.requestedAt).toLocaleString(i18n.locale)}</time>
      <div>
        <span>{i18n.t("workshop.map.sourceCoverage")} <strong>{i18n.number(temporal.availableSources)}/{i18n.number(temporal.sources)}</strong></span>
        <span>{i18n.t("workshop.map.memberStates")} <strong>{i18n.number(temporal.present)}/{i18n.number(temporal.absent)}/{i18n.number(temporal.unknown)}</strong></span>
        <span>{i18n.t("workshop.map.spatialObjects")} <strong>{i18n.number(spatialObjectCount)}/{i18n.number(objectCount)}</strong></span>
        <span>{i18n.t("workshop.map.hiddenObjects")} <strong>{i18n.number(hiddenObjectCount)}</strong></span>
        <span>{i18n.t("workshop.map.visibleRelationships")} <strong>{i18n.number(visibleLineCount)}/{i18n.number(lineCount)}</strong></span>
        <span>{i18n.t("workshop.map.noCoordinates")} <strong>{i18n.number(Math.max(0, objectCount - spatialObjectCount))}</strong></span>
      </div>
      {temporal.partialSources || temporal.truncatedSources ? (
        <small>{i18n.t("workshop.map.partialSources", {
          partial: temporal.partialSources,
          truncated: temporal.truncatedSources
        })}</small>
      ) : null}
      {sourceDetailsOpen && sources?.length ? (
        <section className="workshop-map-source-details" aria-label={i18n.t("workshop.map.sourceDetails")}>
          {sources.map((source) => (
            <article key={`${source.objectSetId}:${source.bindingId ?? ""}`}>
              <header>
                <strong>{source.label}</strong>
                <span>
                  <Tag intent={source.status === "available" ? "success" : "danger"} minimal>{i18n.status(source.status)}</Tag>
                  {onSourceOpen ? (
                    <Button
                      aria-label={i18n.t("workshop.map.openSource")}
                      icon="share"
                      minimal
                      small
                      onClick={() => onSourceOpen(source)}
                    />
                  ) : null}
                  {sourceLineageProjectId ? (
                    <Button
                      active={openLineageSourceKey === runtimeSceneSourceKey(source)}
                      aria-expanded={openLineageSourceKey === runtimeSceneSourceKey(source)}
                      aria-label={i18n.t("workshop.map.governanceLineage")}
                      icon="diagram-tree"
                      minimal
                      small
                      onClick={() => toggleSourceLineage(source)}
                    />
                  ) : null}
                  <Button
                    aria-label={i18n.t("workshop.map.copySourceEvidence")}
                    icon={copiedSourceKey === runtimeSceneSourceKey(source) ? "tick" : "duplicate"}
                    intent={copiedSourceKey === runtimeSceneSourceKey(source) ? "success" : "none"}
                    minimal
                    small
                    onClick={() => { void copySourceEvidence(source); }}
                  />
                  <Button
                    aria-label={i18n.t("workshop.map.exportSourceEvidence")}
                    icon="download"
                    minimal
                    small
                    onClick={() => downloadSourceEvidence(source)}
                  />
                </span>
              </header>
              <p><code>{source.objectSetId}</code></p>
              <div>
                {source.objectTypeId ? <span>{i18n.t("workshop.map.objectType")} <strong>{source.objectTypeId}</strong></span> : null}
                {source.operationalRole ? <span>{i18n.t("workshop.map.operationalRole")} <strong>{source.operationalRole}</strong></span> : null}
                <span>{i18n.t("workshop.map.requiredSource")} <strong>{i18n.bool(source.required)}</strong></span>
              </div>
              {source.history ? (
                <dl>
                  <dt>{i18n.t("workshop.map.requestedAt")}</dt>
                  <dd>{sceneDateTime(source.history.requestedAt, i18n.locale)}</dd>
                  <dt>{i18n.t("workshop.map.snapshot")}</dt>
                  <dd>{source.history.snapshotId ?? i18n.t("common.notAvailable")}</dd>
                  <dt>{i18n.t("workshop.map.snapshotTime")}</dt>
                  <dd>{source.history.snapshotIndexedAt ? sceneDateTime(source.history.snapshotIndexedAt, i18n.locale) : i18n.t("common.notAvailable")}</dd>
                  <dt>{i18n.t("workshop.map.membershipVersion")}</dt>
                  <dd>{source.history.membershipVersion}</dd>
                  <dt>{i18n.t("workshop.map.loadedMembers")}</dt>
                  <dd>{i18n.number(source.history.loadedMembers)}/{i18n.number(source.history.totalMembers)}{source.history.page.nextCursor !== null ? "+" : ""}</dd>
                </dl>
              ) : null}
              {source.diagnostic ? <small>{source.diagnostic}</small> : null}
              {openLineageSourceKey === runtimeSceneSourceKey(source) ? (
                <SourceLineagePanel state={sourceLineageByKey[runtimeSceneSourceKey(source)]} />
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
    </aside>
  );
}
function SourceLineagePanel({ state }: { state?: SourceLineageState }) {
  const i18n = useI18n();
  if (!state || state.status === "loading") {
    return <div className="workshop-map-source-lineage is-loading" role="status">{i18n.t("workshop.map.lineageLoading")}</div>;
  }
  if (state.status === "error") {
    return <div className="workshop-map-source-lineage is-error" role="alert">{state.message}</div>;
  }
  const { response } = state;
  const related = response.lineage.filter((item) => item.node.id !== response.root?.id);
  return (
    <section className="workshop-map-source-lineage" aria-label={i18n.t("workshop.map.governanceLineage")}>
      <header>
        <strong>{i18n.t("workshop.map.governanceLineage")}</strong>
        <span>
          <Tag minimal>{i18n.t("workshop.map.lineageNodes", { count: response.nodes.length })}</Tag>
          <Tag minimal>{i18n.t("workshop.map.lineageEdges", { count: response.edges.length })}</Tag>
        </span>
      </header>
      <small>
        {i18n.t("workshop.map.lineageScope")} <code>{response.provenance.scope}</code>
        {response.provenance.snapshotId ? <> · <code>{response.provenance.snapshotId}</code></> : null}
      </small>
      {related.length ? (
        <ol>
          {related.map((item) => (
            <li className={lineageNodeCanOpen(item.node) ? "is-navigable" : undefined} key={item.node.id}>
              <span>
                <Tag minimal>{item.node.kind}</Tag>
                <Tag minimal>{item.direction}</Tag>
                <small>{i18n.t("workshop.map.lineageDepth", { depth: item.depth })}</small>
              </span>
              {lineageNodeCanOpen(item.node) ? (
                <Button
                  alignText="left"
                  aria-label={i18n.t("workshop.map.openLineageNode", { label: item.node.label })}
                  fill
                  icon={(item.node.icon ?? "share") as never}
                  minimal
                  small
                  text={item.node.label}
                  onClick={() => navigateToPlatformAssetNode(item.node)}
                />
              ) : <strong>{item.node.label}</strong>}
              <code>{item.node.sourceId}</code>
              {Object.keys(item.node.metadata ?? {}).length ? (
                <dl>
                  {Object.entries(item.node.metadata ?? {}).map(([key, value]) => (
                    <span key={key}>
                      <dt>{key}</dt>
                      <dd>{assetMetadataValue(value)}</dd>
                    </span>
                  ))}
                </dl>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <small>{i18n.t("workshop.map.lineageEmpty")}</small>
      )}
      {response.edges.length ? (
        <details>
          <summary>{i18n.t("workshop.map.lineageEdges", { count: response.edges.length })}</summary>
          {response.edges.map((edge) => (
            <code key={edge.id}>{edge.kind}: {edge.from} → {edge.to}</code>
          ))}
        </details>
      ) : null}
    </section>
  );
}

function lineageNodeCanOpen(node: { route?: string }): boolean {
  const currentHref = typeof window === "undefined" ? "http://foundry.local/foundry/" : window.location.href;
  return platformAssetNodeTargetPath(node, currentHref) !== null;
}

function sceneDateTime(value: string, locale: string): string {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? value : timestamp.toLocaleString(locale);
}

function runtimeSceneSourceKey(source: WorkshopRuntimeSceneSourceDiagnostic): string {
  return `${source.objectSetId}:${source.bindingId ?? ""}`;
}

function assetMetadataValue(value: string | number | boolean | string[]): string {
  return Array.isArray(value) ? value.join(", ") : String(value);
}
