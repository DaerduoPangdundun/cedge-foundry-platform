import type { VertexGraphFilter, VertexGraphLayer, VertexGraphState } from "#shared/vertex";
import { Button, Dialog, DialogBody, DialogFooter, Drawer, HTMLSelect, Navbar, NavbarGroup, NavbarHeading, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { OntologyRegistryResponse } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import type { VertexController } from "../controllers/useVertexController";
import { VertexCanvas } from "../canvas/VertexCanvas";
import { VertexControls } from "../panels/VertexControls";
import { VertexInspector } from "../panels/VertexInspector";
import { VertexTimeSelectionBar } from "../timeline/VertexTimeSelectionBar";
import { VertexEventTimeline } from "../timeline/VertexEventTimeline";
import { useI18n } from "../../../i18n/context";

export function VertexWorkspace({ controller, ontology }: { controller: VertexController; ontology: OntologyRegistryResponse | null }) {
  const { graph, document, activeResource } = controller;
  const i18n = useI18n();
  const [addOpen, setAddOpen] = useState(false);
  const [objectTypeId, setObjectTypeId] = useState(ontology?.objectTypes[0]?.id ?? "");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  if (!graph || !document || !activeResource) return null;
  const objectType = ontology?.objectTypes.find((candidate) => candidate.id === objectTypeId);
  function addFilter(layer: VertexGraphLayer, propertyId: string, value: string, operator: "include" | "exclude") {
    const filter: VertexGraphFilter = { id: `filter-${Date.now().toString(36)}`, layerId: layer.id, propertyId, operator, values: [value] };
    controller.updateGraph((current) => ({ ...current, filters: [...current.filters, filter] }));
  }
  return (
    <main className="vertex-workspace">
      <Navbar className="vertex-navbar">
        <NavbarGroup>
          <Button minimal icon="arrow-left" onClick={controller.closeGraph}>{i18n.t("vertex.allGraphs")}</Button>
          <NavbarHeading>{graph.title}</NavbarHeading>
          <Tag minimal>{i18n.status(activeResource.status)}</Tag>
        </NavbarGroup>
        <NavbarGroup align="right">
          <Button minimal icon="history" onClick={() => setHistoryOpen(true)}>{i18n.t("vertex.history")}</Button>
          <Button minimal icon="share" onClick={() => void controller.shareGraph()}>{i18n.t("vertex.share")}</Button>
          <Button minimal icon="duplicate" disabled={!controller.canWrite} onClick={() => void controller.createTemplate()}>{i18n.t("vertex.saveTemplate")}</Button>
          <Button minimal icon="settings" active={controlsOpen} onClick={() => setControlsOpen((value) => !value)}>{i18n.t("vertex.display")}</Button>
          <Button icon="add" disabled={!controller.canWrite} onClick={() => setAddOpen(true)}>{i18n.t("vertex.addObjects")}</Button>
          <Button intent="primary" icon="floppy-disk" loading={controller.saving} disabled={!controller.canWrite} onClick={() => void controller.saveGraph()}>{i18n.t("vertex.save")}</Button>
        </NavbarGroup>
      </Navbar>
      {controller.notice ? <div className="vertex-notice">{controller.notice}</div> : null}
      <VertexTimeSelectionBar
        graph={graph}
        canWrite={controller.canWrite}
        loading={controller.temporalLoading}
        activeAt={controller.temporalActiveAt}
        onChange={(next) => controller.updateGraph(() => next)}
      />
      <div className={`vertex-workspace__body${controlsOpen ? " has-controls" : ""}`}>
        {controlsOpen ? (
          <VertexControls
            graph={graph}
            controller={controller}
            canWrite={controller.canWrite}
            onChange={(next: VertexGraphState) => controller.updateGraph(() => next)}
            onRemoveLayer={controller.removeLayer}
          />
        ) : null}
        <VertexCanvas
          graph={graph}
          nodes={controller.nodes}
          edges={controller.edges}
          objectTypes={ontology?.objectTypes ?? []}
          selectedNodeId={controller.selectedNode?.id ?? null}
          onAddObjects={() => setAddOpen(true)}
          onSelectNode={controller.selectNode}
        />
        <VertexInspector
          graph={graph}
          selectedNode={controller.selectedNode}
          objectTypes={ontology?.objectTypes ?? []}
          links={ontology?.links ?? []}
          canWrite={controller.canWrite}
          onSearchAround={(linkTypeId) => void controller.addRelationship(linkTypeId)}
          onRunTraversal={(name, sourceLayerId, linkTypeIds) => void controller.runTraversal(name, sourceLayerId, linkTypeIds)}
          onClose={() => controller.selectNode(null)}
          onAddFilter={addFilter}
        />
      </div>
      <VertexEventTimeline
        graph={graph}
        recordsByLayer={controller.recordsByLayer}
        objectTypes={ontology?.objectTypes ?? []}
        onChange={(next) => controller.updateGraph(() => next)}
      />
      <Dialog isOpen={addOpen} title={i18n.t("vertex.addOntologyObjects")} onClose={() => setAddOpen(false)}>
        <DialogBody>
          <p>{i18n.t("vertex.addOntologyObjectsDescription")}</p>
          <label className="vertex-dialog-label">{i18n.t("vertex.objectType")}</label>
          <HTMLSelect fill value={objectTypeId} onChange={(event) => setObjectTypeId(event.currentTarget.value)}>
            {(ontology?.objectTypes ?? []).map((type) => <option key={type.id} value={type.id}>{localizedText(type.label, i18n.locale) ?? type.id}</option>)}
          </HTMLSelect>
        </DialogBody>
        <DialogFooter actions={<>
          <Button onClick={() => setAddOpen(false)}>{i18n.t("vertex.cancel")}</Button>
          <Button intent="primary" loading={controller.saving} disabled={!objectTypeId} onClick={async () => {
            await controller.addLayer(objectTypeId, localizedText(objectType?.label, i18n.locale) ?? objectTypeId);
            setAddOpen(false);
          }}>{i18n.t("vertex.addLayer")}</Button>
        </>} />
      </Dialog>
      <Drawer isOpen={historyOpen} title={i18n.t("vertex.graphHistory")} position="right" size={420} onClose={() => setHistoryOpen(false)}>
        <div className="vertex-history">
          <p>{i18n.t("vertex.graphHistoryDescription")}</p>
          {[...document.revisions].reverse().map((revision) => (
            <article key={revision.revision}>
              <Tag intent={revision.revision === document.revisions.at(-1)?.revision ? "primary" : "none"}>v{revision.revision}</Tag>
              <div><strong>{revision.message ?? i18n.t("vertex.savedGraph")}</strong><span>{new Date(revision.savedAt).toLocaleString(i18n.locale)}</span></div>
              <Button small disabled={!controller.canWrite} onClick={() => { controller.revertRevision(revision.revision); setHistoryOpen(false); }}>{i18n.t("vertex.restore")}</Button>
            </article>
          ))}
        </div>
      </Drawer>
    </main>
  );
}
