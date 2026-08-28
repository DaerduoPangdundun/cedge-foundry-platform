import { Button, Card, Dialog, DialogBody, DialogFooter, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

export function VertexHome({
  projectName,
  resources,
  loading,
  saving,
  canWrite,
  onCreate,
  onOpen
}: {
  projectName: string;
  resources: PlatformProjectResourceRecord[];
  loading: boolean;
  saving: boolean;
  canWrite: boolean;
  onCreate: (name: string, template?: PlatformProjectResourceRecord) => Promise<void>;
  onOpen: (resource: PlatformProjectResourceRecord) => void;
}) {
  const i18n = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState(() => i18n.t("vertex.untitledGraph"));
  const [template, setTemplate] = useState<PlatformProjectResourceRecord | undefined>();
  const templates = resources.filter((resource) => resource.tags.includes("vertex-template"));
  const graphs = resources.filter((resource) => !resource.tags.includes("vertex-template"));
  function beginCreate(source?: PlatformProjectResourceRecord) {
    setTemplate(source);
    setName(source ? `${source.name} ${i18n.t("vertex.copySuffix")}` : i18n.t("vertex.untitledGraph"));
    setDialogOpen(true);
  }
  return (
    <main className="vertex-home">
      <header className="vertex-home__hero">
        <div>
          <Tag minimal icon="folder-close">{projectName || i18n.t("vertex.selectProject")}</Tag>
          <h1>Vertex</h1>
          <p>{i18n.t("vertex.description")}</p>
        </div>
        <Button intent="primary" large icon="add" disabled={!canWrite} onClick={() => beginCreate()}>{i18n.t("vertex.newGraph")}</Button>
      </header>
      <section className="vertex-home__section">
        <div className="vertex-section-title"><div><h2>{i18n.t("vertex.systemGraphs")}</h2><p>{i18n.t("vertex.systemGraphsDescription")}</p></div><Button minimal icon="refresh" onClick={() => location.reload()}>{i18n.t("vertex.refresh")}</Button></div>
        {loading ? <Spinner /> : (
          <div className="vertex-card-grid">
            {graphs.map((resource) => (
              <Card interactive key={resource.resourceId} onClick={() => onOpen(resource)}>
                <Icon icon="graph" size={24} />
                <div><h3>{resource.name}</h3><p>{String(resource.metadata?.content && i18n.t("vertex.systemGraph"))}</p></div>
                <footer><Tag minimal>{i18n.status(resource.status)}</Tag><span>{new Date(resource.updatedAt).toLocaleString(i18n.locale)}</span></footer>
              </Card>
            ))}
            {!graphs.length ? <div className="vertex-home__empty"><Icon icon="graph" size={28} /><strong>{i18n.t("vertex.noGraphs")}</strong><span>{i18n.t("vertex.noGraphsDescription")}</span></div> : null}
          </div>
        )}
      </section>
      <section className="vertex-home__section">
        <div className="vertex-section-title"><div><h2>{i18n.t("vertex.templates")}</h2><p>{i18n.t("vertex.templatesDescription")}</p></div></div>
        <div className="vertex-card-grid vertex-card-grid--templates">
          {templates.map((resource) => (
            <Card interactive key={resource.resourceId} onClick={() => beginCreate(resource)}>
              <Icon icon="duplicate" size={22} /><div><h3>{resource.name}</h3><p>{i18n.t("vertex.createGovernedCopy")}</p></div>
            </Card>
          ))}
          {!templates.length ? <Card><Icon icon="learning" /><div><h3>{i18n.t("vertex.startFromOntology")}</h3><p>{i18n.t("vertex.blankGraphDescription")}</p></div></Card> : null}
        </div>
      </section>
      <Dialog isOpen={dialogOpen} title={template ? i18n.t("vertex.createFromTemplate") : i18n.t("vertex.createGraph")} onClose={() => setDialogOpen(false)}>
        <DialogBody>
          <label className="vertex-dialog-label">{i18n.t("vertex.graphName")}</label>
          <InputGroup autoFocus value={name} onChange={(event) => setName(event.currentTarget.value)} />
          {template ? <p>{i18n.t("vertex.template")}: <strong>{template.name}</strong></p> : null}
        </DialogBody>
        <DialogFooter actions={<>
          <Button onClick={() => setDialogOpen(false)}>{i18n.t("vertex.cancel")}</Button>
          <Button intent="primary" loading={saving} disabled={!name.trim()} onClick={async () => { await onCreate(name.trim(), template); setDialogOpen(false); }}>{i18n.t("vertex.create")}</Button>
        </>} />
      </Dialog>
    </main>
  );
}
