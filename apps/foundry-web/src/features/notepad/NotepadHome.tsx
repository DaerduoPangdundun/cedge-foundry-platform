import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  Icon,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import { useMemo, useRef, useState } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../components/layout/ProductContextActions";
import { useI18n } from "../../i18n/context";
import type { FileExplorerRecord } from "../../shared/types";
import {
  notepadDocumentPath,
  notepadDocumentViews,
  notepadReferenceExamples,
  visibleNotepadDocuments,
  type NotepadDocumentView,
  type NotepadReferenceTone
} from "./model/notepadModel";
import type { NotepadDocument } from "./model/notepadProjectResources";

interface NotepadHomeProps {
  documents: NotepadDocument[];
  loading: boolean;
  notice: string | null;
  projectContext: FileExplorerRecord | null;
  projectName: string;
  onCreateDocument: (title: string) => Promise<boolean>;
  onOpenDocument: (id: string) => void;
}

export function NotepadHome({
  documents,
  loading,
  notice,
  projectContext,
  projectName,
  onCreateDocument,
  onOpenDocument
}: NotepadHomeProps) {
  const i18n = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [documentView, setDocumentView] = useState<NotepadDocumentView>("recents");
  const [newTitle, setNewTitle] = useState(i18n.t("notepad.defaultTitle"));
  const displayedDocuments = useMemo(
    () => visibleNotepadDocuments(documents, documentView),
    [documents, documentView]
  );

  async function handleCreateDocument() {
    setCreating(true);
    try {
      const created = await onCreateDocument(newTitle);
      if (created) setCreateOpen(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="notepad-app" aria-label={i18n.t("notepad.title")}>
      <NotepadHomeContextSlots
        onCreateDocument={() => setCreateOpen(true)}
      />
      <main className="notepad-home-canvas">
        <section className="notepad-home-hero" aria-labelledby="notepad-home-title">
          <div className="notepad-home-hero__inner">
            <div className="notepad-home-hero__copy">
              <h1 id="notepad-home-title">{i18n.t("notepad.title")}</h1>
              <p>{i18n.t("notepad.homeDescription")}</p>
            </div>
            <NotepadHeroArt />
          </div>
        </section>

        <div className="notepad-home-content">
          {notice ? <Callout className="notepad-home-notice" intent="warning">{notice}</Callout> : null}
          {loading ? <Callout className="notepad-home-notice">{i18n.t("notepad.loadingProjectDocumentation")}</Callout> : null}

          <section className="notepad-create-panel" aria-labelledby="notepad-create-title">
            <h2 id="notepad-create-title">{i18n.t("notepad.createNewDocument")}</h2>
            <div className="notepad-template-row" aria-label={i18n.t("notepad.createNewDocument")}>
              <button className="notepad-template is-primary" type="button" onClick={() => setCreateOpen(true)}>
                <span className="notepad-template__icon"><Icon icon="document" /></span>
                <span className="notepad-template__body">
                  <strong>{i18n.t("notepad.template.blankTitle")}</strong>
                  <span>{i18n.t("notepad.template.blankDescription")}</span>
                </span>
              </button>
              <button className="notepad-template" type="button" onClick={() => setCreateOpen(true)}>
                <span className="notepad-template__icon"><Icon icon="document-open" /></span>
                <span className="notepad-template__body">
                  <strong>{i18n.t("notepad.template.agentTitle")}</strong>
                  <span>{i18n.t("notepad.template.agentDescription")}</span>
                </span>
              </button>
              <button className="notepad-template" type="button" onClick={() => setCreateOpen(true)}>
                <span className="notepad-template__icon"><Icon icon="clipboard" /></span>
                <span className="notepad-template__body">
                  <strong>{i18n.t("notepad.template.policyTitle")}</strong>
                  <span>{i18n.t("notepad.template.policyDescription")}</span>
                </span>
              </button>
            </div>
          </section>

          <section className="notepad-list-section" aria-labelledby="notepad-view-title">
            <div className="notepad-section-heading">
              <div className="notepad-view-title" id="notepad-view-title">
                <strong>{i18n.t("notepad.viewLabel")}</strong>
                <div className="notepad-view-tabs" role="tablist" aria-label={i18n.t("notepad.viewLabel")}>
                  {notepadDocumentViews.map((view) => (
                    <button
                      aria-selected={documentView === view.id}
                      className={documentView === view.id ? "is-active" : ""}
                      key={view.id}
                      onClick={() => setDocumentView(view.id)}
                      role="tab"
                      type="button"
                    >
                      {i18n.t(view.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="notepad-table-shell">
              <table className="notepad-table">
                <thead>
                  <tr>
                    <th>{i18n.t("notepad.resource")}</th>
                    <th>{i18n.t("notepad.type")}</th>
                    <th>{i18n.t("notepad.author")}</th>
                    <th>{i18n.t("notepad.lastModified")}</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedDocuments.map((document) => (
                    <tr key={document.id} onClick={() => onOpenDocument(document.id)}>
                      <td>
                        <span className="notepad-doc-name"><Icon icon="document" />{document.title}</span>
                        <small>{notepadDocumentPath(document, projectContext, i18n)}</small>
                      </td>
                      <td><Tag minimal>{i18n.t("notepad.documentType")}</Tag></td>
                      <td>{document.owner}</td>
                      <td>{formatDocumentDate(document.updatedAt, i18n)}</td>
                    </tr>
                  ))}
                  {!displayedDocuments.length ? (
                    <tr className="notepad-table-empty">
                      <td colSpan={4}>
                        <strong>{i18n.t("notepad.emptyViewTitle")}</strong>
                        <span>{i18n.t("notepad.emptyViewDescription")}</span>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>

          <section className="notepad-reference-section" aria-labelledby="notepad-reference-title">
            <div className="notepad-section-heading is-reference">
              <div>
                <h2 id="notepad-reference-title">{i18n.t("notepad.referenceTitle")}</h2>
                <p>{i18n.t("notepad.referenceDescription")}</p>
              </div>
            </div>
            <div className="notepad-reference-grid">
              {notepadReferenceExamples.map((example) => (
                <article className="notepad-reference-card" key={example.tone}>
                  <NotepadReferencePreview tone={example.tone} />
                  <h3>{i18n.t(example.titleKey)}</h3>
                  <p>{i18n.t(example.descriptionKey)}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
      </main>

      <CreateDocumentDialog
        creating={creating}
        open={createOpen}
        projectName={projectName}
        title={newTitle}
        onClose={() => setCreateOpen(false)}
        onCreate={handleCreateDocument}
        onTitleChange={setNewTitle}
      />
    </section>
  );
}

function formatDocumentDate(value: string, i18n: ReturnType<typeof useI18n>): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : i18n.dateTime(date);
}

function NotepadHomeContextSlots({
  onCreateDocument
}: {
  onCreateDocument: () => void;
}) {
  const i18n = useI18n();
  const createDocumentLabel = i18n.t("notepad.createNewDocument");
  const helpLabel = i18n.t("notepad.help");
  const handlersRef = useRef({
    onCreateDocument
  });
  handlersRef.current = {
    onCreateDocument
  };
  const actions = useMemo(() => (
    <div className="notepad-home-actions">
      <Button icon="document-open" intent="primary" text={createDocumentLabel} onClick={() => handlersRef.current.onCreateDocument()} />
      <Button icon="help" text={helpLabel} />
    </div>
  ), [createDocumentLabel, helpLabel]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(actions);

  return null;
}

function NotepadHeroArt() {
  return (
    <div className="notepad-home-hero__art" aria-hidden="true">
      <span className="notepad-hero-sheet sheet-back">
        <span />
        <span />
        <span />
      </span>
      <span className="notepad-hero-sheet sheet-front">
        <span className="notepad-hero-title-line" />
        <span className="notepad-hero-chart">
          <span />
        </span>
        <span className="notepad-hero-copy-line wide" />
        <span className="notepad-hero-copy-line" />
      </span>
      <span className="notepad-hero-widget widget-chart"><Icon icon="timeline-line-chart" /></span>
      <span className="notepad-hero-widget widget-object"><Icon icon="cube" /></span>
      <span className="notepad-hero-orbit" />
    </div>
  );
}

function NotepadReferencePreview({ tone }: { tone: NotepadReferenceTone }) {
  return (
    <div className={`notepad-reference-preview tone-${tone}`} aria-hidden="true">
      <span className="notepad-preview-window primary" />
      <span className="notepad-preview-window secondary" />
      <span className="notepad-preview-widget" />
      <span className="notepad-preview-chip" />
      <span className="notepad-preview-line one" />
      <span className="notepad-preview-line two" />
    </div>
  );
}

function CreateDocumentDialog({
  creating,
  open,
  projectName,
  title,
  onClose,
  onCreate,
  onTitleChange
}: {
  creating: boolean;
  open: boolean;
  projectName: string;
  title: string;
  onClose: () => void;
  onCreate: () => void;
  onTitleChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <Dialog icon="document" isOpen={open} title={i18n.t("notepad.createNewDocument")} onClose={onClose}>
      <DialogBody>
        <FormGroup label={i18n.t("notepad.name")}>
          <InputGroup autoFocus value={title} onChange={(event) => onTitleChange(event.target.value)} />
        </FormGroup>
        <FormGroup label={i18n.t("notepad.projectLocation")}>
          <InputGroup disabled value={projectName} />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button text={i18n.t("common.cancel")} onClick={onClose} />
            <Button intent="primary" loading={creating} text={i18n.t("notepad.create")} onClick={onCreate} />
          </>
        }
      />
    </Dialog>
  );
}
