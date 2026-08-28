import type { VertexGraphLayer, VertexGraphState } from "#shared/vertex";
import { Button, Callout, Divider, Icon, Tag } from "@blueprintjs/core";
import type { VertexRuntimeNode } from "../domain/vertexGraphModel";
import type { LinkType, RegistryObjectType } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import { VertexTraversalBuilder } from "./VertexTraversalBuilder";
import { vertexRecordValueAtTime } from "../domain/vertexGraphModel";
import { useI18n } from "../../../i18n/context";

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (Array.isArray(value)) return value.map(String).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function VertexInspector({
  graph,
  selectedNode,
  objectTypes,
  links,
  canWrite,
  onSearchAround,
  onRunTraversal,
  onClose,
  onAddFilter
}: {
  graph: VertexGraphState;
  selectedNode: VertexRuntimeNode | null;
  objectTypes: RegistryObjectType[];
  links: LinkType[];
  canWrite: boolean;
  onSearchAround: (linkTypeId: string) => void;
  onRunTraversal: (name: string, sourceLayerId: string, linkTypeIds: string[]) => void;
  onClose: () => void;
  onAddFilter: (layer: VertexGraphLayer, propertyId: string, value: string, operator: "include" | "exclude") => void;
}) {
  const i18n = useI18n();
  if (!selectedNode) {
    return (
      <aside className="vertex-inspector">
        <div className="vertex-inspector__empty">
          <Icon icon="selection" size={28} />
          <strong>{i18n.t("vertex.selectObject")}</strong>
          <span>{i18n.t("vertex.selectObjectDescription")}</span>
        </div>
      </aside>
    );
  }
  const layer = graph.layers.find((candidate) => candidate.id === selectedNode.layerId)!;
  const objectType = objectTypes.find((candidate) => candidate.id === layer.objectTypeId);
  const eligibleLinks = links.filter((link) => link.from === layer.objectTypeId || link.to === layer.objectTypeId);
  const properties = selectedNode.record ? Object.entries(selectedNode.record.properties) : [];
  return (
    <aside className="vertex-inspector">
      <header>
        <div>
          <Tag minimal>{localizedText(objectType?.label, i18n.locale) ?? layer.name}</Tag>
          <h3>{selectedNode.record?.displayName ?? selectedNode.record?.objectId ?? layer.name}</h3>
        </div>
        <Button minimal icon="cross" aria-label={i18n.t("vertex.closeInspector")} onClick={onClose} />
      </header>
      {!selectedNode.record ? (
        <Callout intent="warning" icon="lock">{i18n.t("vertex.layerRestricted")}</Callout>
      ) : (
        <>
          {selectedNode.record.security ? (
            <Callout icon="shield" intent={selectedNode.record.security.redactedPropertyIds.length ? "warning" : "success"}>
              {i18n.t("vertex.securityEnforced", { count: selectedNode.record.security.redactedPropertyIds.length })}
            </Callout>
          ) : null}
          <section>
            <h4>{i18n.t("vertex.properties")}</h4>
            <dl className="vertex-property-list">
              {properties.map(([key, value]) => (
                <div key={key}>
                  <dt>{localizedText(objectType?.properties.find((property) => property.id === key)?.label, i18n.locale) ?? key}</dt>
                  <dd>{displayValue(value)}</dd>
                  <span>
                    <Button small minimal icon="filter-list" onClick={() => onAddFilter(layer, key, String(value), "include")} />
                    <Button small minimal icon="exclude-row" onClick={() => onAddFilter(layer, key, String(value), "exclude")} />
                  </span>
                </div>
              ))}
            </dl>
          </section>
          {selectedNode.record.timeSeries ? (
            <section>
              <h4>{i18n.t("vertex.timeSeries")}</h4>
              {Object.entries(selectedNode.record.timeSeries.properties).map(([propertyId, samples]) => (
                <div className="vertex-series" key={propertyId}>
                  <span>{propertyId}</span><strong>{displayValue(vertexRecordValueAtTime(selectedNode.record, propertyId, graph.timeSelection.enabled ? graph.timeSelection.cursor : undefined))}</strong><small>{i18n.t("vertex.samples", { count: samples.length })}</small>
                  {graph.timeSelection.comparisons.length ? (
                    <div className="vertex-series__comparisons">
                      {graph.timeSelection.comparisons.map((comparison) => (
                        <Tag key={comparison.id} minimal>{comparison.label}: {displayValue(vertexRecordValueAtTime(selectedNode.record, propertyId, comparison.cursor ?? comparison.to))}</Tag>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}
          {objectType?.event ? (
            <section>
              <h4>{i18n.t("vertex.event")}</h4>
              <p>{displayValue(selectedNode.record.properties[objectType.event.startTimePropertyId])}</p>
            </section>
          ) : null}
          <Divider />
          <section>
            <h4>{i18n.t("vertex.searchAround")}</h4>
            <p>{i18n.t("vertex.searchAroundDescription")}</p>
            <div className="vertex-link-list">
              {eligibleLinks.map((link) => {
                const outgoing = link.from === layer.objectTypeId;
                return (
                  <Button
                    key={link.id}
                    alignText="left"
                    disabled={!canWrite || !outgoing}
                    icon={outgoing ? "arrow-right" : "arrow-left"}
                    rightIcon="chevron-right"
                    onClick={() => onSearchAround(link.id)}
                  >
                    {localizedText(link.label, i18n.locale) ?? link.id}
                  </Button>
                );
              })}
              {!eligibleLinks.length ? <span>{i18n.t("vertex.noPublishedLinks")}</span> : null}
            </div>
            <Divider />
            <h4>{i18n.t("vertex.reusablePath")}</h4>
            <VertexTraversalBuilder sourceLayer={layer} links={links} canWrite={canWrite} onRun={onRunTraversal} />
          </section>
        </>
      )}
    </aside>
  );
}
