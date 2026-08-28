import {
  Button,
  ButtonGroup,
  HTMLSelect,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import {
  NOTEPAD_TABLE_CELL_BORDER_SIDES,
  type NotepadPageBackgroundColor,
  type NotepadPageBorderColor,
  type NotepadPageBorderStyle,
  type NotepadWatermarkColor,
  type NotepadWatermarkLayout,
  type NotepadTableCellVerticalAlignment,
  type NotepadTableCellHorizontalAlignment,
  type NotepadTableCellTextDirection,
  type NotepadTableCellBorderStyle,
  type NotepadTableCellBorderSide,
  type NotepadTableLayoutMode,
  type NotepadTableAlignment,
  type NotepadTableStyle
} from "#shared/notepad";
import { notepadBlankPageInsertionAvailable } from "#notepad-runtime/editor";
import type { NotepadEditorController } from "./useNotepadEditorComposition";
import type { NotepadRibbonTab } from "./notepadEditorContracts";
import { NotepadEditorHomeRibbon } from "./NotepadEditorHomeRibbon";
import { NotepadEditorLayoutRibbon } from "./NotepadEditorLayoutRibbon";

export function NotepadEditorRibbon({ controller }: { controller: NotepadEditorController }) {
  const {
    activeDocument,
    onBack,
    i18n,
    collaboration,
    editor,
    editorState,
    ribbonTab,
    setRibbonTab,
    insertTableToolsOpen,
    setInsertTableToolsOpen,
    showRuler,
    setShowRuler,
    docxBusy,
    imageUploading,
    imageUploadError,
    viewMode,
    setViewMode,
    zoom,
    setZoom,
    navigationOpen,
    setNavigationOpen,
    activeReferencePanel,
    setActiveReferencePanel,
    activePageRegionTarget,
    reviewOpen,
    setReviewOpen,
    setNoteKind,
    rubyAnnotation,
    setRubyAnnotation,
    interchangeFileRef,
    docxFileRef,
    imageFileRef,
    previewExport,
    previewImportFile,
    previewDocxExport,
    previewDocxImport,
    insertPicture,
    readOnly,
    pageSetup,
    pageDecoration,
    referenceTargets,
    citationSources,
    commentThreads,
    pendingTrackedChanges,
    currentPendingTrackedChange,
    applyRubyAnnotation,
    rememberTextFormatSelection,
    openLinkDialog,
    updatePageSetup,
    updatePageDecoration,
    updateWatermark,
    insertBlankPage,
    insertTableOfContents,
    openReferencePanel,
    openPageRegionTarget,
    updateTableOfContents,
    insertBibliography,
    decideTrackedChange,
    selectNextTrackedChange,
    notepadWordRibbonTabs,
    RibbonGroup
  } = controller;
  return (
    <>
      <div className="notepad-ribbon">
              <div className="notepad-ribbon-tabs" role="tablist" aria-label={i18n.t("notepad.ribbon.label")}>
                {notepadWordRibbonTabs.map((tab) => (
                  <Button
                    key={tab.id}
                    active={tab.enabled && ribbonTab === tab.id}
                    className="notepad-ribbon-tab"
                    disabled={!tab.enabled}
                    minimal
                    role="tab"
                    aria-selected={tab.enabled && ribbonTab === tab.id}
                    text={i18n.t(tab.label)}
                    onMouseDown={rememberTextFormatSelection}
                    onClick={() => tab.enabled && setRibbonTab(tab.id as NotepadRibbonTab)}
                  />
                ))}
                <div className="notepad-ribbon-tab-actions" aria-label={i18n.t("notepad.ribbon.quickAccess")}>
                  <Button minimal small disabled text={i18n.t("notepad.ribbon.autosave")} />
                  <Button minimal small disabled icon="floppy-disk" aria-label={i18n.t("notepad.ribbon.save")} />
                  <Button minimal small icon="undo" aria-label={i18n.t("notepad.command.undo")} disabled={!editor || editor.isDestroyed || !editor.isEditable || !editor.can().undo()} onClick={() => !editor?.isDestroyed && editor?.chain().focus().undo().run()} />
                  <Button minimal small icon="redo" aria-label={i18n.t("notepad.command.redo")} disabled={!editor || editor.isDestroyed || !editor.isEditable || !editor.can().redo()} onClick={() => !editor?.isDestroyed && editor?.chain().focus().redo().run()} />
                  <Button minimal small disabled icon="search" text={i18n.t("notepad.ribbon.searchPlaceholder")} />
                </div>
              </div>
      
              <div className={`notepad-toolbar notepad-toolbar--${ribbonTab}${insertTableToolsOpen ? " has-insert-table-tools" : ""}`} role="toolbar" aria-label={i18n.t("notepad.formattingToolbar")}>
                {editor ? (
                  <>
                    {ribbonTab === "file" ? (
                      <>
                        <RibbonGroup className="notepad-ribbon-group--file-navigation" label={i18n.t("notepad.interchange.navigation") }>
                          <Button icon="arrow-left" text={i18n.t("notepad.backToHome")} onClick={onBack} />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--file-import" label={i18n.t("notepad.interchange.importGroup") }>
                          <Button
                            disabled={!editor.isEditable}
                            icon="import"
                            text={i18n.t("notepad.interchange.importText")}
                            onClick={() => interchangeFileRef.current?.click()}
                          />
                          <input
                            ref={interchangeFileRef}
                            className="notepad-interchange-file-input"
                            type="file"
                            accept=".md,.markdown,.txt,text/markdown,text/plain"
                            aria-label={i18n.t("notepad.interchange.importText")}
                            onChange={(event) => void previewImportFile(event.currentTarget.files?.[0])}
                          />
                          <Button
                            disabled={!editor.isEditable || !activeDocument.resourceId || docxBusy}
                            icon="document"
                            loading={docxBusy}
                            text={i18n.t("notepad.docx.importWord")}
                            onClick={() => docxFileRef.current?.click()}
                          />
                          <input
                            ref={docxFileRef}
                            className="notepad-interchange-file-input"
                            type="file"
                            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            aria-label={i18n.t("notepad.docx.importWord")}
                            onChange={(event) => void previewDocxImport(event.currentTarget.files?.[0])}
                          />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--file-export" label={i18n.t("notepad.interchange.exportGroup") }>
                          <Button icon="document" text={i18n.t("notepad.interchange.exportMarkdown")} onClick={() => previewExport("markdown")} />
                          <Button icon="document" text={i18n.t("notepad.interchange.exportPlainText")} onClick={() => previewExport("plainText")} />
                          <Button
                            disabled={!activeDocument.resourceId || docxBusy}
                            icon="document-share"
                            loading={docxBusy}
                            text={i18n.t("notepad.docx.exportWord")}
                            onClick={() => void previewDocxExport()}
                          />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--file-info" label={i18n.t("notepad.interchange.documentInfo") }>
                          <div className="notepad-interchange-summary">
                            <strong>{activeDocument.title}</strong>
                            <span>{i18n.t("notepad.interchange.currentContract")}</span>
                            <span>{i18n.t("notepad.interchange.previewRequired")}</span>
                          </div>
                        </RibbonGroup>
                      </>
                    ) : null}
                    <NotepadEditorHomeRibbon controller={controller} />
                    {ribbonTab === "insert" ? (
                      <>
                        <RibbonGroup className="notepad-ribbon-group--insert-pages" label={i18n.t("notepad.ribbon.insert.pages")}>
                          <ButtonGroup minimal>
                            <Button disabled icon="document" text={i18n.t("notepad.ribbon.insert.coverPage")} />
                            <Button
                              disabled={!editor.isEditable || !notepadBlankPageInsertionAvailable(editor.state)}
                              icon="document"
                              text={i18n.t("notepad.ribbon.insert.blankPage")}
                              onClick={insertBlankPage}
                            />
                            <Button disabled={!editor.isEditable} icon="document" text={i18n.t("notepad.block.insert.pageBreak")} onClick={() => editor.chain().focus().insertContent({ type: "pageBreak" }).run()} />
                            <Button disabled={!editor.isEditable || !editorState.pageBreak} icon="remove" text={i18n.t("notepad.ribbon.deletePageBreak")} onClick={() => editor.chain().focus().deleteSelection().run()} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-tables" label={i18n.t("notepad.ribbon.insert.tables")}>
                          <ButtonGroup minimal vertical>
                            <Button disabled={!editor.isEditable} icon="th" text={i18n.t("notepad.block.insert.table")} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
                            <Button disabled={!editor.isEditable || !editorState.table} icon="trash" text={i18n.t("notepad.ribbon.deleteTable")} onClick={() => editor.chain().focus().deleteTable().run()} />
                            <Button
                              active={insertTableToolsOpen}
                              disabled={!editorState.table}
                              icon="settings"
                              text={i18n.t("notepad.ribbon.insert.tableTools")}
                              onClick={() => setInsertTableToolsOpen((open) => !open)}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-illustrations" label={i18n.t("notepad.ribbon.insert.illustrations")}>
                          <ButtonGroup minimal>
                            <Button
                              disabled={!editor.isEditable || imageUploading}
                              icon="media"
                              loading={imageUploading}
                              text={i18n.t("notepad.ribbon.insert.pictures")}
                              onClick={() => imageFileRef.current?.click()}
                            />
                            <input
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              aria-label={i18n.t("notepad.image.chooseFile")}
                              hidden
                              ref={imageFileRef}
                              type="file"
                              onChange={(event) => void insertPicture(event.currentTarget.files?.[0])}
                            />
                            <Button disabled icon="diagram-tree" text={i18n.t("notepad.ribbon.insert.shapes")} />
                            <Button disabled icon="chart" text={i18n.t("notepad.ribbon.insert.chart")} />
                            <Button
                              disabled={!editor.isEditable}
                              icon="widget"
                              text={i18n.t("notepad.block.insert.metricCard")}
                              onClick={() => editor.chain().focus().insertContent({
                                type: "foundryWidget",
                                attrs: { widgetType: "metricCard", title: i18n.t("notepad.block.insert.metricCard") }
                              }).run()}
                            />
                          </ButtonGroup>
                          {imageUploadError ? <span className="notepad-image-upload-error" role="alert">{imageUploadError}</span> : null}
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-links" label={i18n.t("notepad.ribbon.insert.links")}>
                          <ButtonGroup minimal vertical>
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable}
                              icon="link"
                              text={i18n.t("notepad.ribbon.insert.link")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={openLinkDialog}
                            />
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable}
                              icon="bookmark"
                              text={i18n.t("notepad.ribbon.insert.bookmark")}
                              onClick={() => setNavigationOpen(true)}
                            />
                            <Button
                              disabled={!editor.isEditable || !referenceTargets.length}
                              icon="many-to-one"
                              text={i18n.t("notepad.ribbon.insert.crossReference")}
                              onClick={() => setNavigationOpen(true)}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-header-footer" label={i18n.t("notepad.ribbon.insert.headerFooter")}>
                          <ButtonGroup minimal vertical>
                            <Button
                              active={activePageRegionTarget?.region === "header"}
                              disabled={readOnly}
                              text={i18n.t("notepad.ribbon.insert.header")}
                              onClick={() => openPageRegionTarget("header")}
                            />
                            <Button
                              active={activePageRegionTarget?.region === "footer" && activePageRegionTarget.focusMode === "editor"}
                              disabled={readOnly}
                              text={i18n.t("notepad.ribbon.insert.footer")}
                              onClick={() => openPageRegionTarget("footer")}
                            />
                            <Button
                              active={activePageRegionTarget?.region === "footer" && activePageRegionTarget.focusMode === "pageNumber"}
                              disabled={readOnly}
                              text={i18n.t("notepad.ribbon.insert.pageNumber")}
                              onClick={() => openPageRegionTarget("footer", "pageNumber")}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-text" label={i18n.t("notepad.ribbon.insert.text")}>
                          <div className="notepad-ruby-controls">
                            <InputGroup
                              aria-label={i18n.t("notepad.ruby.annotation")}
                              disabled={!editor.isEditable}
                              maxLength={100}
                              placeholder={i18n.t("notepad.ruby.placeholder")}
                              value={rubyAnnotation}
                              onChange={(event) => setRubyAnnotation(event.currentTarget.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") applyRubyAnnotation();
                              }}
                            />
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable || !rubyAnnotation.trim()}
                              icon="translate"
                              text={i18n.t("notepad.ruby.apply")}
                              onClick={applyRubyAnnotation}
                            />
                            <Button
                              disabled={!editor.isEditable || !editorState.ruby}
                              icon="remove"
                              text={i18n.t("notepad.ruby.remove")}
                              onClick={() => editor.chain().focus().removeNotepadRuby().run()}
                            />
                            <Button disabled text={i18n.t("notepad.ribbon.insert.textBox")} />
                            <Button
                              disabled={!editor.isEditable}
                              icon="minus"
                              text={i18n.t("notepad.ribbon.horizontalRule")}
                              onClick={() => editor.chain().focus().insertContent({ type: "horizontalRule" }).run()}
                            />
                          </div>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--table-tools notepad-ribbon-group--table-structure" label={i18n.t("notepad.ribbon.group.tableStructure")}>
                          <ButtonGroup minimal>
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.rowBefore")} onClick={() => editor.chain().focus().addRowBefore().run()} />
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.rowAfter")} onClick={() => editor.chain().focus().addRowAfter().run()} />
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.deleteRow")} onClick={() => editor.chain().focus().deleteRow().run()} />
                          </ButtonGroup>
                          <ButtonGroup minimal>
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.columnBefore")} onClick={() => editor.chain().focus().addColumnBefore().run()} />
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.columnAfter")} onClick={() => editor.chain().focus().addColumnAfter().run()} />
                            <Button disabled={!editor.isEditable || !editorState.tableCell} text={i18n.t("notepad.ribbon.table.deleteColumn")} onClick={() => editor.chain().focus().deleteColumn().run()} />
                          </ButtonGroup>
                          <ButtonGroup minimal>
                            <Button disabled={!editor.isEditable || !editorState.canMergeCells} text={i18n.t("notepad.ribbon.table.mergeCells")} onClick={() => editor.chain().focus().mergeCells().run()} />
                            <Button disabled={!editor.isEditable || !editorState.canSplitCell} text={i18n.t("notepad.ribbon.table.splitCell")} onClick={() => editor.chain().focus().splitCell().run()} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--table-tools notepad-ribbon-group--table-format" label={i18n.t("notepad.ribbon.group.tableFormat")}>
                          <ButtonGroup minimal>
                            <Button
                              active={editorState.repeatHeaderRows}
                              disabled={!editor.isEditable || !editorState.table}
                              text={i18n.t("notepad.ribbon.table.repeatHeaderRows")}
                              onClick={() => editor.chain().focus().setNotepadTableFormat({
                                repeatHeaderRows: !editorState.repeatHeaderRows
                              }).run()}
                            />
                            <Button
                              active={!editorState.allowRowBreakAcrossPages}
                              disabled={!editor.isEditable || !editorState.table}
                              text={i18n.t("notepad.ribbon.table.keepRowTogether")}
                              onClick={() => editor.chain().focus().setNotepadTableFormat({
                                allowRowBreakAcrossPages: !editorState.allowRowBreakAcrossPages
                              }).run()}
                            />
                            <Button
                              active={editorState.tableCellWrapText}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              text={i18n.t("notepad.ribbon.table.wrapText")}
                              onClick={() => editor.chain().focus().setNotepadTableCellFormat({
                                wrapText: !editorState.tableCellWrapText
                              }).run()}
                            />
                          </ButtonGroup>
                          <div className="notepad-table-format-controls">
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.style")}
                              disabled={!editor.isEditable || !editorState.table}
                              minimal
                              value={editorState.tableStyle}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                tableStyle: event.currentTarget.value as NotepadTableStyle
                              }).run()}
                            >
                              <option value="plainGrid">{i18n.t("notepad.ribbon.table.style.plainGrid")}</option>
                              <option value="headerAccent">{i18n.t("notepad.ribbon.table.style.headerAccent")}</option>
                              <option value="bandedRows">{i18n.t("notepad.ribbon.table.style.bandedRows")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.layout")}
                              disabled={!editor.isEditable || !editorState.table}
                              minimal
                              value={editorState.tableLayoutMode}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                layoutMode: event.currentTarget.value as NotepadTableLayoutMode
                              }).run()}
                            >
                              <option value="fixed">{i18n.t("notepad.ribbon.table.layout.fixed")}</option>
                              <option value="auto">{i18n.t("notepad.ribbon.table.layout.auto")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.width")}
                              disabled={!editor.isEditable || !editorState.table}
                              minimal
                              value={String(editorState.tableWidthPct)}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                widthPct: Number(event.currentTarget.value)
                              }).run()}
                            >
                              {[100, 90, 75, 50].map((width) => (
                                <option key={width} value={width}>{width}%</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.alignment")}
                              disabled={!editor.isEditable || !editorState.table}
                              minimal
                              value={editorState.tableAlignment}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                alignment: event.currentTarget.value as NotepadTableAlignment
                              }).run()}
                            >
                              <option value="left">{i18n.t("notepad.ribbon.table.alignment.left")}</option>
                              <option value="center">{i18n.t("notepad.ribbon.table.alignment.center")}</option>
                              <option value="right">{i18n.t("notepad.ribbon.table.alignment.right")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellSpacing")}
                              disabled={!editor.isEditable || !editorState.table}
                              minimal
                              value={String(editorState.tableCellSpacingPt)}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                cellSpacingPt: Number(event.currentTarget.value)
                              }).run()}
                            >
                              {[0, 1, 2, 3, 4, 6, 8, 12].map((spacing) => (
                                <option key={spacing} value={spacing}>{spacing === 0
                                  ? i18n.t("notepad.ribbon.table.cellSpacing.none")
                                  : `${spacing} pt`}</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.leftIndent")}
                              disabled={!editor.isEditable || !editorState.table || editorState.tableAlignment !== "left"}
                              minimal
                              value={String(editorState.tableLeftIndentMm)}
                              onChange={(event) => editor.chain().focus().setNotepadTableFormat({
                                leftIndentMm: Number(event.currentTarget.value)
                              }).run()}
                            >
                              {[0, 5, 10, 15, 20, 25].map((indent) => (
                                <option key={indent} value={indent}>{indent} mm</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellHorizontalAlign")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={editorState.tableCellHorizontalAlign}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                align: event.currentTarget.value as NotepadTableCellHorizontalAlignment
                              }).run()}
                            >
                              <option value="left">{i18n.t("notepad.ribbon.table.horizontalAlign.left")}</option>
                              <option value="center">{i18n.t("notepad.ribbon.table.horizontalAlign.center")}</option>
                              <option value="right">{i18n.t("notepad.ribbon.table.horizontalAlign.right")}</option>
                              <option value="justify">{i18n.t("notepad.ribbon.table.horizontalAlign.justify")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellVerticalAlign")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={editorState.tableCellVerticalAlign}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                verticalAlign: event.currentTarget.value as NotepadTableCellVerticalAlignment
                              }).run()}
                            >
                              <option value="top">{i18n.t("notepad.ribbon.table.cellAlign.top")}</option>
                              <option value="middle">{i18n.t("notepad.ribbon.table.cellAlign.middle")}</option>
                              <option value="bottom">{i18n.t("notepad.ribbon.table.cellAlign.bottom")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellTextDirection")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={editorState.tableCellTextDirection}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                textDirection: event.currentTarget.value as NotepadTableCellTextDirection
                              }).run()}
                            >
                              <option value="horizontal">{i18n.t("notepad.ribbon.table.textDirection.horizontal")}</option>
                              <option value="verticalRl">{i18n.t("notepad.ribbon.table.textDirection.verticalRl")}</option>
                              <option value="verticalLr">{i18n.t("notepad.ribbon.table.textDirection.verticalLr")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellFill")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={editorState.tableCellBackgroundColor ?? ""}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                backgroundColor: event.currentTarget.value || null
                              }).run()}
                            >
                              <option value="">{i18n.t("notepad.ribbon.table.cellFill.none")}</option>
                              <option value="#d9ecff">{i18n.t("notepad.ribbon.table.cellFill.blue")}</option>
                              <option value="#e7f5e7">{i18n.t("notepad.ribbon.table.cellFill.green")}</option>
                              <option value="#fff3cd">{i18n.t("notepad.ribbon.table.cellFill.yellow")}</option>
                              <option value="#fde2e2">{i18n.t("notepad.ribbon.table.cellFill.red")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellBorderStyle")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={editorState.tableCellBorderStyle ?? "none"}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                borderStyle: event.currentTarget.value as NotepadTableCellBorderStyle
                              }).run()}
                            >
                              <option value="none">{i18n.t("notepad.ribbon.table.border.none")}</option>
                              <option value="solid">{i18n.t("notepad.ribbon.table.border.solid")}</option>
                              <option value="double">{i18n.t("notepad.ribbon.table.border.double")}</option>
                              <option value="dashed">{i18n.t("notepad.ribbon.table.border.dashed")}</option>
                              <option value="dotted">{i18n.t("notepad.ribbon.table.border.dotted")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellBorderColor")}
                              disabled={!editor.isEditable || !editorState.tableCell || !editorState.tableCellBorderStyle}
                              minimal
                              value={editorState.tableCellBorderColor ?? "#5f6b7c"}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                borderColor: event.currentTarget.value
                              }).run()}
                            >
                              <option value="#5f6b7c">{i18n.t("notepad.ribbon.table.border.gray")}</option>
                              <option value="#1f4b7a">{i18n.t("notepad.ribbon.table.border.blue")}</option>
                              <option value="#b83232">{i18n.t("notepad.ribbon.table.border.red")}</option>
                              <option value="#1f7a4d">{i18n.t("notepad.ribbon.table.border.green")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellBorderWidth")}
                              disabled={!editor.isEditable || !editorState.tableCell || !editorState.tableCellBorderStyle}
                              minimal
                              value={String(editorState.tableCellBorderWidthPt ?? 1)}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                borderWidthPt: Number(event.currentTarget.value)
                              }).run()}
                            >
                              {[0.5, 1, 1.5, 2, 3].map((width) => (
                                <option key={width} value={width}>{width} pt</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.cellBorderSides")}
                              disabled={!editor.isEditable || !editorState.tableCell || !editorState.tableCellBorderStyle}
                              minimal
                              value={editorState.tableCellBorderScope}
                              onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                borderSides: event.currentTarget.value === "all"
                                  ? [...NOTEPAD_TABLE_CELL_BORDER_SIDES]
                                  : [event.currentTarget.value as NotepadTableCellBorderSide]
                              }).run()}
                            >
                              {editorState.tableCellBorderScope === "custom" ? (
                                <option value="custom" disabled>{i18n.t("notepad.ribbon.table.border.custom")}</option>
                              ) : null}
                              <option value="all">{i18n.t("notepad.ribbon.table.border.all")}</option>
                              <option value="top">{i18n.t("notepad.ribbon.table.border.top")}</option>
                              <option value="right">{i18n.t("notepad.ribbon.table.border.right")}</option>
                              <option value="bottom">{i18n.t("notepad.ribbon.table.border.bottom")}</option>
                              <option value="left">{i18n.t("notepad.ribbon.table.border.left")}</option>
                            </HTMLSelect>
                            {([
                              ["paddingTopPt", "notepad.ribbon.table.cellPaddingTop"],
                              ["paddingRightPt", "notepad.ribbon.table.cellPaddingRight"],
                              ["paddingBottomPt", "notepad.ribbon.table.cellPaddingBottom"],
                              ["paddingLeftPt", "notepad.ribbon.table.cellPaddingLeft"]
                            ] as const).map(([property, label]) => (
                              <HTMLSelect
                                aria-label={i18n.t(label)}
                                disabled={!editor.isEditable || !editorState.tableCell}
                                key={property}
                                minimal
                                value={String(editorState[property] ?? "")}
                                onChange={(event) => editor.chain().focus().setNotepadTableCellFormat({
                                  [property]: event.currentTarget.value ? Number(event.currentTarget.value) : null
                                }).run()}
                              >
                                <option value="">{i18n.t("notepad.ribbon.table.cellPaddingDefault")}</option>
                                {[0, 2, 4, 6, 8, 12, 16, 24].map((padding) => (
                                  <option key={padding} value={padding}>{padding} pt</option>
                                ))}
                              </HTMLSelect>
                            ))}
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.table.rowMinimumHeight")}
                              disabled={!editor.isEditable || !editorState.tableCell}
                              minimal
                              value={String(editorState.rowMinimumHeightPt ?? "")}
                              onChange={(event) => editor.chain().focus().setNotepadTableRowFormat({
                                minimumHeightPt: event.currentTarget.value ? Number(event.currentTarget.value) : null
                              }).run()}
                            >
                              <option value="">{i18n.t("notepad.ribbon.table.rowHeightAuto")}</option>
                              {[12, 18, 24, 30, 36, 48, 72, 96].map((height) => (
                                <option key={height} value={height}>{height} pt</option>
                              ))}
                            </HTMLSelect>
                          </div>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--insert-symbols" label={i18n.t("notepad.ribbon.insert.symbols")}>
                          <ButtonGroup minimal vertical>
                            <Button disabled icon="function" text={i18n.t("notepad.ribbon.insert.equation")} />
                            <Button disabled text={i18n.t("notepad.ribbon.insert.symbol")} />
                          </ButtonGroup>
                        </RibbonGroup>
                      </>
                    ) : null}
      
                    {ribbonTab === "design" ? (
                      <>
                        <RibbonGroup label={i18n.t("notepad.pageDecoration.group")}>
                          <div className="notepad-page-decoration-controls">
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageDecoration.background")}
                              disabled={readOnly}
                              minimal
                              value={pageDecoration.backgroundColor}
                              onChange={(event) => updatePageDecoration({
                                backgroundColor: event.currentTarget.value as NotepadPageBackgroundColor
                              })}
                            >
                              <option value="#ffffff">{i18n.t("notepad.pageDecoration.background.white")}</option>
                              <option value="#f7f9fb">{i18n.t("notepad.pageDecoration.background.gray")}</option>
                              <option value="#fffdf3">{i18n.t("notepad.pageDecoration.background.ivory")}</option>
                              <option value="#f3f8ff">{i18n.t("notepad.pageDecoration.background.blue")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageDecoration.borderStyle")}
                              disabled={readOnly}
                              minimal
                              value={pageDecoration.borderStyle ?? ""}
                              onChange={(event) => updatePageDecoration({
                                borderStyle: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadPageBorderStyle
                                  : null
                              })}
                            >
                              <option value="">{i18n.t("notepad.pageDecoration.border.none")}</option>
                              <option value="solid">{i18n.t("notepad.pageDecoration.border.solid")}</option>
                              <option value="double">{i18n.t("notepad.pageDecoration.border.double")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageDecoration.borderColor")}
                              disabled={readOnly || !pageDecoration.borderStyle}
                              minimal
                              value={pageDecoration.borderColor ?? "#5f6b7c"}
                              onChange={(event) => updatePageDecoration({ borderColor: event.currentTarget.value as NotepadPageBorderColor })}
                            >
                              <option value="#20252b">{i18n.t("notepad.pageDecoration.color.dark")}</option>
                              <option value="#5f6b7c">{i18n.t("notepad.pageDecoration.color.gray")}</option>
                              <option value="#1f5f99">{i18n.t("notepad.pageDecoration.color.blue")}</option>
                              <option value="#d9822b">{i18n.t("notepad.pageDecoration.color.orange")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageDecoration.borderWidth")}
                              disabled={readOnly || !pageDecoration.borderStyle}
                              minimal
                              value={String(pageDecoration.borderWidthPt ?? 1)}
                              onChange={(event) => updatePageDecoration({ borderWidthPt: Number(event.currentTarget.value) })}
                            >
                              {[0.5, 1, 1.5, 2, 3].map((width) => <option key={width} value={width}>{width} pt</option>)}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageDecoration.borderOffset")}
                              disabled={readOnly || !pageDecoration.borderStyle}
                              minimal
                              value={String(pageDecoration.borderOffsetMm ?? 10)}
                              onChange={(event) => updatePageDecoration({ borderOffsetMm: Number(event.currentTarget.value) })}
                            >
                              {[5, 10, 15, 20].map((offset) => <option key={offset} value={offset}>{offset} mm</option>)}
                            </HTMLSelect>
                          </div>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.watermark.group")}>
                          <div className="notepad-watermark-controls">
                            <InputGroup
                              aria-label={i18n.t("notepad.watermark.text")}
                              disabled={readOnly}
                              maxLength={80}
                              placeholder={i18n.t("notepad.watermark.placeholder")}
                              value={pageSetup.watermark?.text ?? ""}
                              onChange={(event) => {
                                if (event.currentTarget.value.trim()) updateWatermark({ text: event.currentTarget.value });
                              }}
                            />
                            <HTMLSelect
                              aria-label={i18n.t("notepad.watermark.layout")}
                              disabled={readOnly || !pageSetup.watermark}
                              minimal
                              value={pageSetup.watermark?.layout ?? "diagonal"}
                              onChange={(event) => updateWatermark({ layout: event.currentTarget.value as NotepadWatermarkLayout })}
                            >
                              <option value="diagonal">{i18n.t("notepad.watermark.diagonal")}</option>
                              <option value="horizontal">{i18n.t("notepad.watermark.horizontal")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.watermark.color")}
                              disabled={readOnly || !pageSetup.watermark}
                              minimal
                              value={pageSetup.watermark?.color ?? "#5f6b7c"}
                              onChange={(event) => updateWatermark({ color: event.currentTarget.value as NotepadWatermarkColor })}
                            >
                              <option value="#5f6b7c">{i18n.t("notepad.watermark.gray")}</option>
                              <option value="#1f5f99">{i18n.t("notepad.watermark.blue")}</option>
                              <option value="#b83232">{i18n.t("notepad.watermark.red")}</option>
                            </HTMLSelect>
                            <Button
                              disabled={readOnly || !pageSetup.watermark}
                              icon="trash"
                              text={i18n.t("notepad.watermark.clear")}
                              onClick={() => updatePageSetup({ watermark: undefined })}
                            />
                          </div>
                        </RibbonGroup>
                      </>
                    ) : null}
      
                    {ribbonTab === "references" ? (
                      <>
                        <RibbonGroup label={i18n.t("notepad.ribbon.references.toc")}>
                          <ButtonGroup minimal vertical>
                            <Button disabled={!editor.isEditable} icon="list" text={i18n.t("notepad.block.insert.tableOfContents")} onClick={insertTableOfContents} />
                            <Button disabled={!editor.isEditable || !editorState.hasTableOfContents} icon="refresh" text={i18n.t("notepad.toc.update")} onClick={updateTableOfContents} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.ribbon.references.footnotes")}>
                          <ButtonGroup minimal vertical>
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable}
                              text={i18n.t("notepad.ribbon.references.insertFootnote")}
                              onClick={() => {
                                setNoteKind("footnote");
                                openReferencePanel("note");
                              }}
                            />
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable}
                              text={i18n.t("notepad.ribbon.references.insertEndnote")}
                              onClick={() => {
                                setNoteKind("endnote");
                                openReferencePanel("note");
                              }}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.ribbon.references.citations")}>
                          <ButtonGroup minimal vertical>
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable}
                              text={i18n.t("notepad.ribbon.references.insertCitation")}
                              onClick={() => openReferencePanel("citation")}
                            />
                            <Button
                              disabled={!editor.isEditable}
                              text={i18n.t("notepad.ribbon.references.manageSources")}
                              onClick={() => openReferencePanel("citation")}
                            />
                            <Button
                              disabled={!editor.isEditable || !citationSources.length}
                              text={i18n.t("notepad.ribbon.references.bibliography")}
                              onClick={insertBibliography}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.ribbon.references.captions")}>
                          <ButtonGroup minimal vertical>
                            <Button
                              disabled={!editor.isEditable}
                              text={i18n.t("notepad.ribbon.references.insertCaption")}
                              onClick={() => openReferencePanel("caption")}
                            />
                            <Button
                              disabled={!editor.isEditable || !editorState.inlineInsertionAvailable || !referenceTargets.length}
                              text={i18n.t("notepad.ribbon.references.crossReference")}
                              onClick={() => openReferencePanel("crossReference")}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.ribbon.references.index")}>
                          <ButtonGroup minimal vertical>
                            <Button disabled text={i18n.t("notepad.ribbon.references.markEntry")} />
                            <Button disabled text={i18n.t("notepad.ribbon.references.insertIndex")} />
                          </ButtonGroup>
                        </RibbonGroup>
                      </>
                    ) : null}
      
                    <NotepadEditorLayoutRibbon controller={controller} />
                    {ribbonTab === "view" ? (
                      <>
                        <RibbonGroup label={i18n.t("notepad.ribbon.group.viewMode")}>
                          <ButtonGroup minimal>
                            <Button active={viewMode === "page"} icon="document" text={i18n.t("notepad.ribbon.view.page")} onClick={() => setViewMode("page")} />
                            <Button active={viewMode === "web"} icon="application" text={i18n.t("notepad.ribbon.view.web")} onClick={() => setViewMode("web")} />
                            <Button active={showRuler} text={i18n.t("notepad.ruler.label")} onClick={() => setShowRuler((visible) => !visible)} />
                            <Button active={navigationOpen && !activeReferencePanel} icon="list-detail-view" text={i18n.t("notepad.navigation.pane")} onClick={() => {
                              setActiveReferencePanel(null);
                              setNavigationOpen((open) => !open);
                            }} />
                            <Button active={reviewOpen} icon="comment" text={i18n.t("notepad.review.pane")} onClick={() => setReviewOpen((open) => !open)} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.editorStatus.zoom")}>
                          <ButtonGroup minimal>
                            {[80, 100, 120].map((value) => (
                              <Button key={value} active={zoom === value} text={`${value}%`} onClick={() => setZoom(value)} />
                            ))}
                          </ButtonGroup>
                        </RibbonGroup>
                      </>
                    ) : null}
      
                    {ribbonTab === "review" ? (
                      <>
                        <RibbonGroup className="notepad-ribbon-group--review-comments" label={i18n.t("notepad.review.comments")}>
                          <ButtonGroup minimal>
                            <Button
                              disabled={readOnly || !editor || editor.state.selection.empty}
                              icon="comment"
                              text={i18n.t("notepad.review.newComment")}
                              onClick={() => setReviewOpen(true)}
                            />
                            <Button
                              active={reviewOpen}
                              icon="panel-stats"
                              text={i18n.t("notepad.review.pane")}
                              onClick={() => setReviewOpen((open) => !open)}
                            />
                          </ButtonGroup>
                          <Tag minimal>{i18n.t("notepad.review.openCount", { count: commentThreads.filter((thread) => thread.status === "open").length })}</Tag>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--review-tracking" label={i18n.t("notepad.review.trackChanges")}>
                          <Button
                            active={reviewOpen}
                            icon="changes"
                            text={i18n.t("notepad.review.trackChanges")}
                            onClick={() => setReviewOpen(true)}
                          />
                          <Tag minimal>{i18n.t("notepad.review.pendingChangeCount", { count: pendingTrackedChanges.length })}</Tag>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--review-changes" label={i18n.t("notepad.review.changes")}>
                          <ButtonGroup minimal>
                            <Button
                              disabled={!currentPendingTrackedChange}
                              icon="tick"
                              intent="success"
                              text={i18n.t("notepad.review.accept")}
                              onClick={() => currentPendingTrackedChange && decideTrackedChange(currentPendingTrackedChange.changeId, "accepted")}
                            />
                            <Button
                              disabled={!currentPendingTrackedChange}
                              icon="cross"
                              intent="danger"
                              text={i18n.t("notepad.review.reject")}
                              onClick={() => currentPendingTrackedChange && decideTrackedChange(currentPendingTrackedChange.changeId, "rejected")}
                            />
                            <Button
                              disabled={!pendingTrackedChanges.length}
                              icon="arrow-right"
                              text={i18n.t("notepad.review.goToChange")}
                              onClick={selectNextTrackedChange}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                      </>
                    ) : null}
                  </>
                ) : <span>{collaboration.mode === "error" ? collaboration.error : i18n.t("notepad.loadingProjectDocumentation")}</span>}
              </div>
            </div>
    </>
  );
}
