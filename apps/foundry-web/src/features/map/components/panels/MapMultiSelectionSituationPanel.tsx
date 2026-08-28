import {
  Button,
  ButtonGroup,
  Callout,
  HTMLSelect,
  Icon,
  Spinner,
  Tag,
  TextArea
} from "@blueprintjs/core";
import type {
  PlatformApplicationsResponse,
  PlatformOperationalApplicationSituationItem,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  OperationalSituation,
  type OperationalSituationRoleFilter
} from "../../../operational-app";
import { mapObjectPoints } from "../../model/data/mapData";
import type { MapAnnotation } from "../../model/annotations/mapAnnotations";
import type { MapLayerState, MapSelection } from "../../model/shared/mapTypes";
import { useMapOperationalSituation } from "../../runtime/hooks/useMapOperationalSituation";
import { useMapSituationScopePreview } from "../../runtime/hooks/useMapSituationScopePreview";
import { useMapSituationScopeAwareness } from "../../runtime/hooks/useMapSituationScopeAwareness";

type MultiSelectionView = "situation" | "selection";

export function MapMultiSelectionSituationPanel({
  applicationRegistry,
  annotations,
  layers,
  onAnnotationFocus,
  onSelectionFocus,
  projectId,
  selections
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  annotations: readonly MapAnnotation[];
  layers: readonly MapLayerState[];
  onAnnotationFocus: (annotation: MapAnnotation) => void;
  onSelectionFocus: (selection: MapSelection) => void;
  projectId?: string;
  selections: readonly MapSelection[];
}) {
  const i18n = useI18n();
  const [view, setView] = useState<MultiSelectionView>("situation");
  const [role, setRole] = useState<OperationalSituationRoleFilter>("all");
  const [assessmentInput, setAssessmentInput] = useState("");
  const selectedObjectTypeIds = useMemo(
    () => [...new Set(selections.map((selection) => selection.objectTypeId))],
    [selections]
  );
  const situationRuntime = useMapOperationalSituation({
    applicationRegistry,
    projectId,
    selectedObjectTypeIds
  });
  const scopeRuntime = useMapSituationScopePreview({
    application: situationRuntime.application,
    selections,
    situation: situationRuntime.situation
  });
  const selectionKey = useMemo(() => JSON.stringify(selections.map((selection) => [
    selection.objectTypeId,
    selection.objectId,
    selection.bindingId
  ]).sort()), [selections]);
  const scopeAwareness = useMapSituationScopeAwareness({
    application: situationRuntime.application,
    preview: scopeRuntime.preview,
    selectionKey
  });
  useEffect(() => {
    setAssessmentInput("");
  }, [
    situationRuntime.application?.applicationId,
    selectionKey,
    scopeRuntime.preview?.ontologyVersion,
    scopeRuntime.preview?.resolvedScope.scopeHash,
    scopeRuntime.preview?.resolvedScope.executionEvidenceDigest
  ]);
  const selectionsByIdentity = useMemo(() => new Map(
    selections.map((selection) => [
      mapSituationObjectIdentity(selection.objectTypeId, selection.objectId),
      selection
    ])
  ), [selections]);
  const focusableSelection = (item: PlatformOperationalApplicationSituationItem) => (
    mapSituationItemSelection(item, layers, selectionsByIdentity)
  );

  return (
    <section className="map-multi-selection-situation">
      <ButtonGroup fill>
        <Button
          active={view === "situation"}
          icon="predictive-analysis"
          onClick={() => setView("situation")}
          text={i18n.t("map.multiObjectSituation")}
        />
        <Button
          active={view === "selection"}
          icon="selection"
          onClick={() => setView("selection")}
          text={i18n.t("map.multiObjectSelection")}
        />
      </ButtonGroup>

      {view === "selection" ? (
        <MapSelectedItemsList
          annotations={annotations}
          onAnnotationFocus={onAnnotationFocus}
          onSelectionFocus={onSelectionFocus}
          selections={selections}
        />
      ) : applicationRegistry == null ? (
        <div className="map-multi-selection-situation__loading">
          <Spinner size={16} />
          <span>{i18n.t("map.loadingCurrentSituation")}</span>
        </div>
      ) : !situationRuntime.applications.length ? (
        <Callout icon="info-sign" title={i18n.t("map.noOperationalSituationApplicationTitle")}>
          {i18n.t("map.noOperationalSituationApplication")}
        </Callout>
      ) : (
        <>
          <label className="map-multi-selection-situation__application">
            <span>{i18n.t("map.operationalSituationApplication")}</span>
            <HTMLSelect
              fill
              value={situationRuntime.application?.applicationId ?? ""}
              onChange={(event) => situationRuntime.onApplicationChange(event.currentTarget.value)}
            >
              {situationRuntime.applications.map((application) => (
                <option key={application.applicationId} value={application.applicationId}>
                  {application.title}
                </option>
              ))}
            </HTMLSelect>
          </label>
          {situationRuntime.loading ? (
            <div className="map-multi-selection-situation__loading">
              <Spinner size={16} />
              <span>{i18n.t("map.loadingCurrentSituation")}</span>
            </div>
          ) : situationRuntime.error ? (
            <Callout icon="error" intent="danger" title={i18n.t("map.operationalSituationLoadFailed")}>
              {situationRuntime.error}
            </Callout>
          ) : situationRuntime.situation ? (
            <>
              <OperationalSituation
                canFocusObject={(item) => Boolean(focusableSelection(item))}
                onFocusObject={(item) => {
                  const selected = focusableSelection(item);
                  if (selected) onSelectionFocus(selected);
                }}
                onRoleChange={setRole}
                role={role}
                situation={situationRuntime.situation}
              />
              {scopeRuntime.loading ? (
                <div className="map-multi-selection-situation__loading">
                  <Spinner size={16} />
                  <span>{i18n.t("map.situationScopeResolving")}</span>
                </div>
              ) : scopeRuntime.error ? (
                <Callout icon="error" intent="danger" title={i18n.t("map.situationScopeUnavailable")}>
                  {scopeRuntime.error}
                </Callout>
              ) : scopeRuntime.preview ? (
                <>
                  <MapSituationScopePreviewSummary preview={scopeRuntime.preview} />
                  <section className="map-situation-scope-awareness">
                    <label>
                      <span>{i18n.t("map.situationScopeAssessmentInput")}</span>
                      <TextArea
                        fill
                        maxLength={4_000}
                        onChange={(event) => setAssessmentInput(event.currentTarget.value)}
                        placeholder={i18n.t("map.situationScopeAssessmentPlaceholder")}
                        rows={3}
                        value={assessmentInput}
                      />
                    </label>
                    {!scopeAwareness.canRun ? (
                      <Callout compact intent="warning">
                        {situationRuntime.application?.producer !== "agent"
                          ? i18n.t("map.situationScopeAssessmentAgentRequired")
                          : i18n.t("map.situationScopeAssessmentReadyRequired")}
                      </Callout>
                    ) : null}
                    {scopeAwareness.error ? <Callout compact intent="danger">{scopeAwareness.error}</Callout> : null}
                    {scopeAwareness.running ? (
                      <Button
                        fill
                        icon="stop"
                        intent="warning"
                        onClick={scopeAwareness.cancel}
                        text={i18n.t("map.cancelAssessment")}
                      />
                    ) : (
                      <Button
                        disabled={!scopeAwareness.canRun}
                        fill
                        icon="predictive-analysis"
                        intent="primary"
                        onClick={() => void scopeAwareness.runAssessment(assessmentInput)}
                        text={i18n.t("map.situationScopeRunAssessment")}
                      />
                    )}
                    {scopeAwareness.run?.situationScope ? (
                      <article className="map-situation-scope-awareness__result">
                        <strong>{i18n.t("map.situationScopeAssessmentResult")}</strong>
                        <p>{scopeAwareness.run.run.answer}</p>
                        <small>{i18n.t("map.situationScopeRunId")}: {scopeAwareness.run.run.runId}</small>
                        <small>{i18n.t("map.situationScopeHash")}: {scopeAwareness.run.situationScope.resolvedScope.scopeHash}</small>
                        <small>{i18n.t("map.situationScopeEvidenceDigest")}: {scopeAwareness.run.run.audit.situationScope?.evidenceDigest}</small>
                        {scopeAwareness.run.run.audit.situationScope?.projection.truncated ? (
                          <Callout compact intent="warning">
                            {i18n.t("map.situationScopeEvidenceTruncated", {
                              omitted: scopeAwareness.run.run.audit.situationScope.projection.propertiesOmitted,
                              values: scopeAwareness.run.run.audit.situationScope.projection.propertyValuesTruncated
                            })}
                          </Callout>
                        ) : null}
                      </article>
                    ) : null}
                  </section>
                </>
              ) : (
                <Callout icon="disable" intent="warning" title={i18n.t("map.situationScopeBlocked")}>
                  {scopeRuntime.candidateStatus === "anchor_limit_exceeded"
                    ? i18n.t("map.situationScopeAnchorLimit")
                    : scopeRuntime.candidateStatus === "insufficient_selections"
                      ? i18n.t("map.situationScopeNeedsMultiple")
                      : scopeRuntime.candidateStatus === "selection_source_unavailable"
                        ? i18n.t("map.situationScopeSelectionSourceUnavailable")
                        : i18n.t("map.situationScopeSourcesUnavailable")}
                </Callout>
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function MapSituationScopePreviewSummary({
  preview
}: {
  preview: PlatformOperationalApplicationSituationScopePreviewResponse;
}) {
  const i18n = useI18n();
  const coverage = preview.resolvedScope.coverage;
  return (
    <section className="map-situation-scope-preview">
      <header>
        <strong>{i18n.t("map.situationScopePreview")}</strong>
        <Tag intent={coverage.state === "ready" ? "success" : coverage.state === "partial" ? "warning" : "danger"}>
          {i18n.t(`map.situationScopeCoverage.${coverage.state}`)}
        </Tag>
      </header>
      <dl>
        <div><dt>{i18n.t("map.situationScopeApplicationVersion")}</dt><dd>{preview.applicationVersion ?? i18n.t("map.situationScopeUnavailableValue")}</dd></div>
        <div><dt>{i18n.t("map.situationScopeOntologyVersion")}</dt><dd>{preview.ontologyVersion}</dd></div>
        <div><dt>{i18n.t("map.situationScopeAcceptedAnchors")}</dt><dd>{coverage.acceptedAnchors}</dd></div>
        <div><dt>{i18n.t("map.situationScopeRejectedAnchors")}</dt><dd>{coverage.rejectedAnchors}</dd></div>
        <div><dt>{i18n.t("map.situationScopeObjects")}</dt><dd>{coverage.objects}</dd></div>
        <div><dt>{i18n.t("map.situationScopeEdges")}</dt><dd>{coverage.edges}</dd></div>
        <div><dt>{i18n.t("map.situationScopeActions")}</dt><dd>{preview.applicableActionTypeIds.length}</dd></div>
      </dl>
      <div className="map-situation-scope-preview__versions">
        <strong>{i18n.t("map.situationScopeMembershipVersions")}</strong>
        {preview.resolvedScope.membershipVersions.map((membership) => (
          <small key={JSON.stringify([membership.objectSetId, membership.bindingId])}>
            {membership.objectSetId}: {membership.membershipVersion ?? membership.status}
          </small>
        ))}
      </div>
      {preview.resolvedScope.diagnostics.length ? (
        <ul>{preview.resolvedScope.diagnostics.map((diagnostic) => <li key={diagnostic}>{diagnostic}</li>)}</ul>
      ) : null}
      <small className="map-situation-scope-preview__hash">{i18n.t("map.situationScopeHash")}: {preview.resolvedScope.scopeHash}</small>
      <small className="map-situation-scope-preview__hash">{i18n.t("map.situationScopeEvidenceDigest")}: {preview.resolvedScope.executionEvidenceDigest}</small>
    </section>
  );
}

function MapSelectedItemsList({
  annotations,
  onAnnotationFocus,
  selections,
  onSelectionFocus
}: {
  annotations: readonly MapAnnotation[];
  onAnnotationFocus: (annotation: MapAnnotation) => void;
  selections: readonly MapSelection[];
  onSelectionFocus: (selection: MapSelection) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="map-application__selection-list">
      <header>
        <strong>{i18n.t("map.selectedItemCount", { count: selections.length + annotations.length })}</strong>
        <span>{i18n.t("map.multiSelectionHint")}</span>
      </header>
      <div>
        {annotations.map((selected) => (
          <button key={selected.id} onClick={() => onAnnotationFocus(selected)} type="button">
            <Icon icon="edit" />
            <span>
              <strong>{selected.title || i18n.t("map.untitledAnnotation")}</strong>
              <small>{i18n.t(`map.annotation.${selected.shape}`)}</small>
            </span>
          </button>
        ))}
        {selections.map((selected) => (
          <button
            key={`${selected.objectTypeId}:${selected.objectId}:${selected.bindingId}`}
            onClick={() => onSelectionFocus(selected)}
            type="button"
          >
            <Icon icon="map-marker" />
            <span>
              <strong>{selected.displayName}</strong>
              <small>{selected.objectTypeId}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function mapSituationItemSelection(
  item: PlatformOperationalApplicationSituationItem,
  layers: readonly MapLayerState[],
  selectedByIdentity: ReadonlyMap<string, MapSelection>
): MapSelection | null {
  const identity = mapSituationObjectIdentity(item.record.objectTypeId, item.record.objectId);
  const selected = selectedByIdentity.get(identity);
  if (selected) return selected;
  const layer = layers.find((candidate) => candidate.objectType.id === item.record.objectTypeId);
  if (!layer) return null;
  const point = layer.points.find((candidate) => candidate.objectId === item.record.objectId)
    ?? mapObjectPoints([item.record], layer.objectType)[0];
  if (!point) return null;
  return {
    objectTypeId: item.record.objectTypeId,
    objectId: item.record.objectId,
    displayName: item.record.displayName?.trim() || item.title || item.record.objectId,
    bindingId: point.bindingId,
    layerId: layer.id,
    point,
    renderSource: "object",
    record: item.record
  };
}

export function mapSituationObjectIdentity(objectTypeId: string, objectId: string): string {
  return JSON.stringify([objectTypeId, objectId]);
}
