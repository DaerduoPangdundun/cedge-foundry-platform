import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter
} from "@blueprintjs/core";
import { lazy, Suspense } from "react";
import type { NotepadEditorController } from "./useNotepadEditorComposition";

const LazyNotepadEditorDocumentDialogs = lazy(() =>
  import("./NotepadEditorDocumentDialogs").then((module) => ({ default: module.NotepadEditorDocumentDialogs }))
);
const LazyNotepadEditorFormattingDialogs = lazy(() =>
  import("./NotepadEditorFormattingDialogs").then((module) => ({ default: module.NotepadEditorFormattingDialogs }))
);

export function NotepadEditorDialogs({ controller }: { controller: NotepadEditorController }) {
  const {
    bottomAccessory,
    notice,
    i18n,
    collaboration,
    editorState,
    statisticsDialogOpen,
    setStatisticsDialogOpen,
    zoom,
    setZoom,
    pagination,
    currentPageIndex,
    documentStatistics,
    selectionStatistics,
    changeZoom,
    StatisticsRow
  } = controller;
  const documentDialogsOpen = Boolean(
    controller.pasteSpecialOpen
    || controller.interchangePreview
    || controller.interchangeError
    || controller.docxPreview
    || controller.docxError
    || controller.sortDialogOpen
    || controller.columnDialogOpen
    || controller.lineNumberDialogOpen
    || controller.pageSetupDialogOpen
  );
  const formattingDialogsOpen = Boolean(
    controller.paragraphDecorationDialogOpen
    || controller.advancedFontOpen
    || controller.paragraphDialogOpen
    || controller.tabStopDialogOpen
    || controller.linkDialogOpen
  );

  return (
    <>
      {documentDialogsOpen ? (
        <Suspense fallback={<span aria-busy="true" className="notepad-dialog-loading" role="status" />}>
          <LazyNotepadEditorDocumentDialogs controller={controller} />
        </Suspense>
      ) : null}
      {formattingDialogsOpen ? (
        <Suspense fallback={<span aria-busy="true" className="notepad-dialog-loading" role="status" />}>
          <LazyNotepadEditorFormattingDialogs controller={controller} />
        </Suspense>
      ) : null}
      <Dialog
              className="notepad-statistics-dialog"
              isOpen={statisticsDialogOpen}
              title={i18n.t("notepad.statistics.title")}
              onClose={() => setStatisticsDialogOpen(false)}
            >
              <DialogBody>
                <p className="notepad-statistics-description">{i18n.t("notepad.statistics.description")}</p>
                <dl className="notepad-statistics-grid">
                  <StatisticsRow label={i18n.t("notepad.statistics.words")} value={documentStatistics.words} />
                  <StatisticsRow label={i18n.t("notepad.statistics.cjkCharacters")} value={documentStatistics.cjkCharacters} />
                  <StatisticsRow label={i18n.t("notepad.statistics.latinWords")} value={documentStatistics.latinWords} />
                  <StatisticsRow label={i18n.t("notepad.statistics.numericTokens")} value={documentStatistics.numericTokens} />
                  <StatisticsRow label={i18n.t("notepad.statistics.charactersNoSpaces")} value={documentStatistics.charactersWithoutSpaces} />
                  <StatisticsRow label={i18n.t("notepad.statistics.charactersWithSpaces")} value={documentStatistics.charactersWithSpaces} />
                  <StatisticsRow label={i18n.t("notepad.statistics.paragraphs")} value={documentStatistics.paragraphs} />
                  <StatisticsRow label={i18n.t("notepad.statistics.lines")} value={documentStatistics.lines} />
                  <StatisticsRow label={i18n.t("notepad.statistics.readingTime")} value={i18n.t("notepad.statistics.minutes", { count: documentStatistics.readingTimeMinutes })} />
                </dl>
                {selectionStatistics ? (
                  <section className="notepad-selection-statistics" aria-label={i18n.t("notepad.statistics.selection") }>
                    <strong>{i18n.t("notepad.statistics.selection")}</strong>
                    <span>{i18n.t("notepad.statistics.selectionSummary", {
                      words: selectionStatistics.words,
                      characters: selectionStatistics.charactersWithSpaces
                    })}</span>
                  </section>
                ) : null}
              </DialogBody>
              <DialogFooter actions={<Button intent="primary" text={i18n.t("notepad.statistics.close")} onClick={() => setStatisticsDialogOpen(false)} />} />
            </Dialog>
      <footer className="notepad-statusbar">
              {bottomAccessory ? <div className="notepad-statusbar-accessory">{bottomAccessory}</div> : null}
              <div className="notepad-statusbar-document-state">
                <span>{`${i18n.t("notepad.editorStatus.currentPage", { current: currentPageIndex + 1, total: pagination.pages.length })} · ${i18n.t("notepad.editorStatus.currentSection", { section: editorState.currentSection })}`}</span>
                <Button
                  minimal
                  small
                  className="notepad-statusbar-statistics"
                  icon="chart"
                  text={selectionStatistics
                    ? i18n.t("notepad.editorStatus.selectedWords", { selected: selectionStatistics.words, total: documentStatistics.words })
                    : i18n.t("notepad.editorStatus.words", { count: documentStatistics.words })}
                  onClick={() => setStatisticsDialogOpen(true)}
                />
              </div>
              <span className="notepad-statusbar-runtime">ProseMirror · Yjs</span>
              <div className="notepad-zoom-controls" aria-label={i18n.t("notepad.editorStatus.zoom")}>
                <Button minimal small icon="zoom-out" aria-label={i18n.t("notepad.editorStatus.zoomOut")} disabled={zoom <= 50} onClick={() => changeZoom(-10)} />
                <button className="notepad-zoom-value" type="button" onClick={() => setZoom(100)}>{zoom}%</button>
                <Button minimal small icon="zoom-in" aria-label={i18n.t("notepad.editorStatus.zoomIn")} disabled={zoom >= 160} onClick={() => changeZoom(10)} />
              </div>
            </footer>
      {collaboration.mode === "error" ? <Callout className="notepad-editor-notice" intent="danger">{collaboration.error}</Callout> : null}
      {notice ? <Callout className="notepad-editor-notice" intent="warning">{notice}</Callout> : null}
    </>
  );
}
