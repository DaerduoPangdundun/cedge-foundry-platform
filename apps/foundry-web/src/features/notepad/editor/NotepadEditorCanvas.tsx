import {
  Button,
  ButtonGroup,
  HTMLSelect,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import {
  resolveNotepadPageDecoration,
  resolveNotepadLineNumbering,
  type NotepadCaptionKind,
  type NotepadCitationStyle,
  type NotepadCrossReferenceDisplayMode,
  type NotepadNoteKind,
  type NotepadPageRegion,
  type NotepadLineNumberMode,
  type NotepadPageSetup,
  type NotepadPageSize
} from "#shared/notepad";
import { notepadSectionRegionYjsField } from "#notepad-runtime/transformer";
import { NotepadPageRegionEditor } from "./NotepadPageRegionEditor";
import { NotepadRuler } from "./NotepadRuler";

import type { NotepadEditorController } from "./useNotepadEditorComposition";

export function NotepadEditorCanvas({ controller }: { controller: NotepadEditorController }) {
  const {
    activeDocument,
    i18n,
    editor,
    editorState,
    tabStopAlignment,
    tabStopLeader,
    showFormattingMarks,
    showRuler,
    viewMode,
    navigationOpen,
    activeReferencePanel,
    activePageRegionTarget,
    pageRegionFocusRequest,
    reviewOpen,
    setReviewOpen,
    commentBody,
    setCommentBody,
    commentReplyByThread,
    setCommentReplyByThread,
    trackedReplacement,
    setTrackedReplacement,
    findQuery,
    setFindQuery,
    replaceValue,
    setReplaceValue,
    findCaseSensitive,
    setFindCaseSensitive,
    findWholeWord,
    setFindWholeWord,
    activeMatchIndex,
    setActiveMatchIndex,
    bookmarkName,
    setBookmarkName,
    referenceTargetId,
    setReferenceTargetId,
    referenceDisplayMode,
    setReferenceDisplayMode,
    noteKind,
    setNoteKind,
    noteText,
    setNoteText,
    captionKind,
    setCaptionKind,
    captionText,
    setCaptionText,
    citationTitle,
    setCitationTitle,
    citationAuthors,
    setCitationAuthors,
    citationYear,
    setCitationYear,
    citationStyle,
    setCitationStyle,
    citationSourceId,
    setCitationSourceId,
    citationLocator,
    setCitationLocator,
    editorHostRef,
    findInputRef,
    replaceInputRef,
    contentRef,
    crossReferencePanelRef,
    notePanelRef,
    captionPanelRef,
    citationPanelRef,
    readOnly,
    pageRegionBinding,
    sectionStates,
    currentSectionId,
    pageSetup,
    pagination,
    lineNumberMarkers,
    currentPageIndex,
    currentPage,
    rulerContentLeftMm,
    rulerContentWidthMm,
    basePageRegionOptions,
    currentPageRegionVariant,
    headerSourceSectionId,
    footerSourceSectionId,
    headerContent,
    footerContent,
    pageDecoration,
    logicalPageNumbers,
    workspaceStyle,
    findMatches,
    outlineItems,
    referenceTargets,
    referenceDiagnostics,
    noteEntries,
    citationSources,
    citationDiagnostics,
    commentThreads,
    commentDiagnostics,
    trackedChanges,
    trackedChangeDiagnostics,
    updateParagraphFormat,
    rememberTextFormatSelection,
    updatePageRegion,
    closeNavigationSearch,
    selectFindMatch,
    replaceMatches,
    replaceCurrentMatchAndSelectNext,
    selectOutlinePosition,
    numberedOutlineTitle,
    insertBookmark,
    insertCrossReference,
    refreshCrossReferences,
    insertNote,
    insertCaption,
    insertCaptionIndex,
    updateCaptionIndexes,
    addCitationSource,
    insertCitation,
    insertBibliography,
    refreshCitations,
    addComment,
    replyToComment,
    toggleCommentResolved,
    selectCommentAnchor,
    trackChange,
    decideTrackedChange,
    selectTrackedChange,
    notepadPageRegionDisplayText,
    resolveSectionPageRegionOptionsFromStates,
    sectionRegionDocument,
    pageRegionVariantForPaginationPage,
    pageSetupStyle,
    pageFrameStyle,
    pageRegionLayerStyle,
    watermarkStyle
  } = controller;
  return (
    <>
      {showRuler && viewMode === "page" ? <NotepadRuler
              contentLeftMm={rulerContentLeftMm}
              contentWidthMm={rulerContentWidthMm}
              disabled={readOnly || !editorState.paragraphFormatAvailable || viewMode !== "page"}
              firstLineIndentMm={editorState.firstLineIndentMm}
              firstLineIndentMixed={editorState.firstLineIndentMmMixed}
              labels={{
                ruler: i18n.t("notepad.ruler.label"),
                firstLine: i18n.t("notepad.ruler.firstLineIndent"),
                hanging: i18n.t("notepad.ruler.hangingIndent"),
                left: i18n.t("notepad.ruler.leftIndent"),
                right: i18n.t("notepad.ruler.rightIndent"),
                addTabStop: i18n.t("notepad.ruler.addTabStop"),
                removeTabStop: i18n.t("notepad.ruler.removeTabStop")
              }}
              leftIndentMm={editorState.leftIndentMm}
              leftIndentMixed={editorState.leftIndentMmMixed}
              pageIndex={currentPageIndex}
              pageSetup={pageSetup}
              rightIndentMm={editorState.rightIndentMm}
              rightIndentMixed={editorState.rightIndentMmMixed}
              tabStopAlignment={tabStopAlignment}
              tabStopLeader={tabStopLeader}
              tabStops={editorState.tabStops}
              onChange={updateParagraphFormat}
              onRememberSelection={rememberTextFormatSelection}
            /> : null}
      <div className={`notepad-editor-workspace is-${viewMode}-view${showFormattingMarks ? " is-showing-format-marks" : ""}`}>
              {navigationOpen ? (
                <aside className="notepad-navigation-pane" aria-label={i18n.t("notepad.navigation.pane")}>
                  <div className="notepad-navigation-header">
                    <strong>{i18n.t("notepad.navigation.pane")}</strong>
                    <Button minimal icon="cross" aria-label={i18n.t("notepad.navigation.close")} onClick={() => {
                      closeNavigationSearch();
                    }} />
                  </div>
                  <section
                    className="notepad-find-panel"
                    aria-label={i18n.t("notepad.navigation.findReplace")}
                    onKeyDown={(event) => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      closeNavigationSearch();
                    }}
                  >
                    <InputGroup
                      aria-label={i18n.t("notepad.navigation.findInput")}
                      inputRef={findInputRef}
                      leftIcon="search"
                      placeholder={i18n.t("notepad.navigation.findPlaceholder")}
                      value={findQuery}
                      onChange={(event) => {
                        setFindQuery(event.currentTarget.value);
                        setActiveMatchIndex(-1);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" || !findMatches.length) return;
                        event.preventDefault();
                        selectFindMatch(event.shiftKey
                          ? activeMatchIndex <= 0 ? findMatches.length - 1 : activeMatchIndex - 1
                          : activeMatchIndex + 1);
                      }}
                    />
                    <div className="notepad-find-options">
                      <Button small active={findCaseSensitive} text={i18n.t("notepad.navigation.matchCase")} onClick={() => {
                        setFindCaseSensitive((value) => !value);
                        setActiveMatchIndex(-1);
                      }} />
                      <Button small active={findWholeWord} text={i18n.t("notepad.navigation.wholeWord")} onClick={() => {
                        setFindWholeWord((value) => !value);
                        setActiveMatchIndex(-1);
                      }} />
                    </div>
                    <div className="notepad-find-summary">
                      <span>{i18n.t("notepad.navigation.resultCount", { count: findMatches.length })}</span>
                      <ButtonGroup minimal>
                        <Button icon="chevron-up" aria-label={i18n.t("notepad.navigation.previous")} disabled={!findMatches.length} onClick={() => selectFindMatch(activeMatchIndex <= 0 ? findMatches.length - 1 : activeMatchIndex - 1)} />
                        <Button icon="chevron-down" aria-label={i18n.t("notepad.navigation.next")} disabled={!findMatches.length} onClick={() => selectFindMatch(activeMatchIndex + 1)} />
                      </ButtonGroup>
                    </div>
                    <InputGroup
                      aria-label={i18n.t("notepad.navigation.replaceInput")}
                      inputRef={replaceInputRef}
                      placeholder={i18n.t("notepad.navigation.replacePlaceholder")}
                      value={replaceValue}
                      onChange={(event) => setReplaceValue(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        replaceCurrentMatchAndSelectNext();
                      }}
                    />
                    <ButtonGroup fill>
                      <Button disabled={!editor?.isEditable || !findMatches.length} text={i18n.t("notepad.navigation.replace")} onClick={replaceCurrentMatchAndSelectNext} />
                      <Button disabled={!editor?.isEditable || !findMatches.length} text={i18n.t("notepad.navigation.replaceAll")} onClick={() => replaceMatches(findMatches)} />
                    </ButtonGroup>
                    <div className="notepad-find-results">
                      {findMatches.slice(0, 50).map((match, index) => (
                        <Button
                          active={index === activeMatchIndex}
                          alignText="left"
                          fill
                          key={`${match.from}:${match.to}`}
                          minimal
                          text={match.preview}
                          onClick={() => selectFindMatch(index)}
                        />
                      ))}
                    </div>
                  </section>
                  <section className="notepad-outline" aria-label={i18n.t("notepad.navigation.outline")}>
                    <strong>{i18n.t("notepad.navigation.outline")}</strong>
                    {outlineItems.length ? outlineItems.map((item) => (
                      <Button
                        alignText="left"
                        className={`notepad-outline-level-${item.level}`}
                        fill
                        key={item.nodeId ?? `${item.position}:${item.title}`}
                        minimal
                        text={numberedOutlineTitle(item)}
                        onClick={() => selectOutlinePosition(item.position)}
                      />
                    )) : <span>{i18n.t("notepad.navigation.noHeadings")}</span>}
                  </section>
                  <section
                    ref={crossReferencePanelRef}
                    className={`notepad-reference-panel${activeReferencePanel === "crossReference" ? " is-ribbon-target" : ""}`}
                    aria-label={i18n.t("notepad.reference.panel")}
                  >
                    <strong>{i18n.t("notepad.reference.panel")}</strong>
                    <InputGroup
                      aria-label={i18n.t("notepad.reference.bookmarkName")}
                      placeholder={i18n.t("notepad.reference.bookmarkPlaceholder")}
                      value={bookmarkName}
                      onChange={(event) => setBookmarkName(event.currentTarget.value)}
                    />
                    <Button
                      disabled={!editor?.isEditable || !editorState.inlineInsertionAvailable || !bookmarkName.trim()}
                      icon="bookmark"
                      text={i18n.t("notepad.reference.insertBookmark")}
                      onClick={insertBookmark}
                    />
                    <HTMLSelect
                      aria-label={i18n.t("notepad.reference.target")}
                      disabled={!referenceTargets.length}
                      fill
                      value={referenceTargetId || referenceTargets[0]?.nodeId || ""}
                      onChange={(event) => setReferenceTargetId(event.currentTarget.value)}
                    >
                      {referenceTargets.map((target) => (
                        <option key={target.nodeId} value={target.nodeId}>
                          {target.kind === "bookmark" ? `🔖 ${target.title}` : target.title}
                        </option>
                      ))}
                    </HTMLSelect>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.reference.displayMode")}
                      fill
                      value={referenceDisplayMode}
                      onChange={(event) => setReferenceDisplayMode(event.currentTarget.value as NotepadCrossReferenceDisplayMode)}
                    >
                      <option value="title">{i18n.t("notepad.reference.mode.title")}</option>
                      <option value="pageNumber">{i18n.t("notepad.reference.mode.pageNumber")}</option>
                      <option value="titleAndPage">{i18n.t("notepad.reference.mode.titleAndPage")}</option>
                    </HTMLSelect>
                    <ButtonGroup fill>
                      <Button
                        disabled={!editor?.isEditable || !editorState.inlineInsertionAvailable || !referenceTargets.length}
                        text={i18n.t("notepad.reference.insert")}
                        onClick={insertCrossReference}
                      />
                      <Button
                        disabled={!editor?.isEditable || !referenceDiagnostics.length}
                        text={i18n.t("notepad.reference.refresh")}
                        onClick={refreshCrossReferences}
                      />
                    </ButtonGroup>
                    <span className={referenceDiagnostics.some((item) => item.status === "missing") ? "has-missing" : ""}>
                      {i18n.t("notepad.reference.missingCount", {
                        count: referenceDiagnostics.filter((item) => item.status === "missing").length
                      })}
                    </span>
                  </section>
                  <section
                    ref={notePanelRef}
                    className={`notepad-note-panel${activeReferencePanel === "note" ? " is-ribbon-target" : ""}`}
                    aria-label={i18n.t("notepad.note.panel")}
                  >
                    <strong>{i18n.t("notepad.note.panel")}</strong>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.note.kind")}
                      fill
                      value={noteKind}
                      onChange={(event) => setNoteKind(event.currentTarget.value as NotepadNoteKind)}
                    >
                      <option value="footnote">{i18n.t("notepad.note.footnote")}</option>
                      <option value="endnote">{i18n.t("notepad.note.endnote")}</option>
                    </HTMLSelect>
                    <TextArea
                      aria-label={i18n.t("notepad.note.text")}
                      fill
                      maxLength={4_000}
                      placeholder={i18n.t("notepad.note.placeholder")}
                      value={noteText}
                      onChange={(event) => setNoteText(event.currentTarget.value)}
                    />
                    <Button
                      disabled={!editor?.isEditable || !editorState.inlineInsertionAvailable || !noteText.trim()}
                      icon="annotation"
                      text={i18n.t("notepad.note.insert")}
                      onClick={insertNote}
                    />
                  </section>
                  <section
                    ref={captionPanelRef}
                    className={`notepad-caption-panel${activeReferencePanel === "caption" ? " is-ribbon-target" : ""}`}
                    aria-label={i18n.t("notepad.caption.panel")}
                  >
                    <strong>{i18n.t("notepad.caption.panel")}</strong>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.caption.kind")}
                      fill
                      value={captionKind}
                      onChange={(event) => setCaptionKind(event.currentTarget.value as NotepadCaptionKind)}
                    >
                      <option value="figure">{i18n.t("notepad.caption.figure")}</option>
                      <option value="table">{i18n.t("notepad.caption.table")}</option>
                      <option value="equation">{i18n.t("notepad.caption.equation")}</option>
                    </HTMLSelect>
                    <InputGroup
                      aria-label={i18n.t("notepad.caption.text")}
                      maxLength={500}
                      placeholder={i18n.t("notepad.caption.placeholder")}
                      value={captionText}
                      onChange={(event) => setCaptionText(event.currentTarget.value)}
                    />
                    <Button
                      disabled={!editor?.isEditable || !captionText.trim()}
                      icon="label"
                      text={i18n.t("notepad.caption.insert")}
                      onClick={insertCaption}
                    />
                    <ButtonGroup fill>
                      <Button
                        disabled={!editor?.isEditable}
                        text={i18n.t("notepad.caption.insertIndex")}
                        onClick={insertCaptionIndex}
                      />
                      <Button
                        disabled={!editor?.isEditable || !editorState.hasCaptionIndex}
                        text={i18n.t("notepad.caption.updateIndexes")}
                        onClick={updateCaptionIndexes}
                      />
                    </ButtonGroup>
                  </section>
                  <section
                    ref={citationPanelRef}
                    className={`notepad-citation-panel${activeReferencePanel === "citation" ? " is-ribbon-target" : ""}`}
                    aria-label={i18n.t("notepad.citation.panel")}
                  >
                    <strong>{i18n.t("notepad.citation.panel")}</strong>
                    <InputGroup aria-label={i18n.t("notepad.citation.sourceTitle")} placeholder={i18n.t("notepad.citation.sourceTitle")} value={citationTitle} onChange={(event) => setCitationTitle(event.currentTarget.value)} />
                    <InputGroup aria-label={i18n.t("notepad.citation.authors")} placeholder={i18n.t("notepad.citation.authorsPlaceholder")} value={citationAuthors} onChange={(event) => setCitationAuthors(event.currentTarget.value)} />
                    <InputGroup aria-label={i18n.t("notepad.citation.year")} placeholder="2026" value={citationYear} onChange={(event) => setCitationYear(event.currentTarget.value)} />
                    <Button disabled={!citationTitle.trim() || !citationAuthors.trim()} text={i18n.t("notepad.citation.addSource")} onClick={addCitationSource} />
                    <HTMLSelect aria-label={i18n.t("notepad.citation.source")} disabled={!citationSources.length} fill value={citationSourceId || citationSources[0]?.sourceId || ""} onChange={(event) => setCitationSourceId(event.currentTarget.value)}>
                      {citationSources.map((source) => <option key={source.sourceId} value={source.sourceId}>{source.title}</option>)}
                    </HTMLSelect>
                    <HTMLSelect aria-label={i18n.t("notepad.citation.style")} fill value={citationStyle} onChange={(event) => setCitationStyle(event.currentTarget.value as NotepadCitationStyle)}>
                      <option value="authorYear">{i18n.t("notepad.citation.authorYear")}</option>
                      <option value="numeric">{i18n.t("notepad.citation.numeric")}</option>
                    </HTMLSelect>
                    <InputGroup aria-label={i18n.t("notepad.citation.locator")} placeholder="p. 18 / 第 18 页" value={citationLocator} onChange={(event) => setCitationLocator(event.currentTarget.value)} />
                    <ButtonGroup fill>
                      <Button disabled={!editor?.isEditable || !editorState.inlineInsertionAvailable || !citationSources.length} text={i18n.t("notepad.citation.insert")} onClick={insertCitation} />
                      <Button disabled={!editor?.isEditable || !citationSources.length} text={i18n.t("notepad.citation.insertBibliography")} onClick={insertBibliography} />
                    </ButtonGroup>
                    <Button disabled={!editor?.isEditable || !citationDiagnostics.length} text={i18n.t("notepad.citation.refresh")} onClick={refreshCitations} />
                    <span>{i18n.t("notepad.citation.missingCount", { count: citationDiagnostics.filter((item) => item.status === "missing").length })}</span>
                  </section>
                </aside>
              ) : null}
              <div className="notepad-editor-document-area" style={workspaceStyle}>
                {viewMode === "page" ? (
                  <div
                    className="notepad-page-stack"
                    data-page-count={pagination.pages.length}
                    style={{ height: `${pagination.surfaceHeightPx}px`, width: `${pagination.surfaceWidthPx}px` }}
                  >
                    {pagination.pages.map((paginationPage) => {
                      const pageFootnotes = pagination.footnotes.find((group) => group.pageIndex === paginationPage.index);
                      const variant = pageRegionVariantForPaginationPage(
                        pagination.pages,
                        paginationPage,
                        resolveSectionPageRegionOptionsFromStates(
                          basePageRegionOptions,
                          contentRef.current.document,
                          sectionStates,
                          paginationPage.sectionId
                        )
                      );
                      return (
                      <article
                        aria-hidden="true"
                        className={`notepad-page${paginationPage.index === currentPageIndex ? " is-current" : ""}`}
                        data-page-number={logicalPageNumbers[paginationPage.index]}
                        data-page-size={paginationPage.pageSetup.pageSize}
                        data-page-orientation={paginationPage.pageSetup.orientation}
                        data-page-background={resolveNotepadPageDecoration(paginationPage.pageSetup).backgroundColor}
                        data-page-border-style={resolveNotepadPageDecoration(paginationPage.pageSetup).borderStyle ?? "none"}
                        data-line-numbering-mode={resolveNotepadLineNumbering(paginationPage.pageSetup).mode}
                        data-section-id={paginationPage.sectionId}
                        key={`${paginationPage.index}:${paginationPage.sectionId}`}
                        style={pageFrameStyle(paginationPage)}
                      >
                        {paginationPage.pageSetup.watermark ? (
                          <span
                            aria-hidden="true"
                            className="notepad-watermark"
                            data-watermark-layout={paginationPage.pageSetup.watermark.layout}
                            style={watermarkStyle(paginationPage.pageSetup.watermark)}
                          >
                            {paginationPage.pageSetup.watermark.text}
                          </span>
                        ) : null}
                        {paginationPage.columns.filter((column) => column.separator).map((column) => (
                          <span
                            aria-hidden="true"
                            className="notepad-column-separator"
                            data-column-index={column.index}
                            key={column.index}
                            style={{
                              height: `${column.heightPx}px`,
                              left: `${column.leftPx - paginationPage.leftPx - ((column.leftPx - (paginationPage.columns[column.index - 1]?.leftPx ?? column.leftPx) - (paginationPage.columns[column.index - 1]?.widthPx ?? 0)) / 2)}px`,
                              top: `${paginationPage.contentTopPx}px`
                            }}
                          />
                        ))}
                        {lineNumberMarkers.filter((marker) => marker.pageIndex === paginationPage.index).map((marker) => (
                          <span
                            aria-hidden="true"
                            className="notepad-line-number"
                            data-column-index={marker.columnIndex}
                            key={`${marker.columnIndex}:${marker.number}:${marker.topPx}`}
                            style={{
                              height: `${marker.heightPx}px`,
                              left: `${marker.leftPx}px`,
                              lineHeight: `${marker.heightPx}px`,
                              top: `${marker.topPx}px`
                            }}
                          >
                            {marker.number}
                          </span>
                        ))}
                        {paginationPage.index === currentPageIndex ? null : (
                          <>
                            <div className="notepad-page-region-preview is-header">
                              {notepadPageRegionDisplayText(sectionRegionDocument(contentRef.current, paginationPage.sectionId, "header", variant), logicalPageNumbers[paginationPage.index] ?? String(paginationPage.index + 1), pagination.pages.length)}
                            </div>
                            <div className="notepad-page-region-preview is-footer">
                              {notepadPageRegionDisplayText(sectionRegionDocument(contentRef.current, paginationPage.sectionId, "footer", variant), logicalPageNumbers[paginationPage.index] ?? String(paginationPage.index + 1), pagination.pages.length)}
                            </div>
                          </>
                        )}
                        <span className="notepad-page-number">{logicalPageNumbers[paginationPage.index]}</span>
                        {pageFootnotes?.entries.length ? (
                          <div
                            className={`notepad-page-footnotes${pageFootnotes.overflow ? " has-overflow" : ""}`}
                            data-notepad-footnote-reserved-height={pageFootnotes.reservedHeightPx}
                          >
                            <ol>
                              {pageFootnotes.entries.map((entry) => (
                                <li key={`${entry.noteId}:${entry.fragmentIndex}`} value={entry.number}>
                                  {entry.continuedFromPrevious ? <em>{i18n.t("notepad.note.continued")} </em> : null}
                                  {entry.noteText}
                                  {entry.continuesOnNext ? <em> {i18n.t("notepad.note.continues")}</em> : null}
                                </li>
                              ))}
                            </ol>
                          </div>
                        ) : null}
                      </article>
                      );
                    })}
                    <div className="notepad-pagination-editor-layer" key="notepad-editor-layer">
                      <div ref={editorHostRef} />
                    </div>
                    <div className="notepad-active-page-regions" key="notepad-active-page-regions" style={pageRegionLayerStyle(currentPage)}>
                      <NotepadPageRegionEditor
                        active={activePageRegionTarget?.region === "header"}
                        collaborationBinding={pageRegionBinding}
                        content={headerContent}
                        documentId={activeDocument.id}
                        editable={!readOnly}
                        field={notepadSectionRegionYjsField(headerSourceSectionId, "header", currentPageRegionVariant)}
                        label={i18n.t("notepad.pageRegion.header")}
                        insertPageNumberLabel={i18n.t("notepad.pageField.insertPageNumber")}
                        insertPageCountLabel={i18n.t("notepad.pageField.insertPageCount")}
                        placeholder={i18n.t("notepad.pageRegion.headerPlaceholder")}
                        pageNumber={logicalPageNumbers[currentPageIndex] ?? String(currentPageIndex + 1)}
                        pageCount={pagination.pages.length}
                        focusMode={activePageRegionTarget?.region === "header" ? activePageRegionTarget.focusMode : "editor"}
                        focusRequest={pageRegionFocusRequest}
                        region="header"
                        onUpdate={(document) => updatePageRegion("header", headerSourceSectionId, document, currentPageRegionVariant)}
                      />
                      <NotepadPageRegionEditor
                        active={activePageRegionTarget?.region === "footer"}
                        collaborationBinding={pageRegionBinding}
                        content={footerContent}
                        documentId={activeDocument.id}
                        editable={!readOnly}
                        field={notepadSectionRegionYjsField(footerSourceSectionId, "footer", currentPageRegionVariant)}
                        label={i18n.t("notepad.pageRegion.footer")}
                        insertPageNumberLabel={i18n.t("notepad.pageField.insertPageNumber")}
                        insertPageCountLabel={i18n.t("notepad.pageField.insertPageCount")}
                        placeholder={i18n.t("notepad.pageRegion.footerPlaceholder")}
                        pageNumber={logicalPageNumbers[currentPageIndex] ?? String(currentPageIndex + 1)}
                        pageCount={pagination.pages.length}
                        focusMode={activePageRegionTarget?.region === "footer" ? activePageRegionTarget.focusMode : "editor"}
                        focusRequest={pageRegionFocusRequest}
                        region="footer"
                        onUpdate={(document) => updatePageRegion("footer", footerSourceSectionId, document, currentPageRegionVariant)}
                      />
                    </div>
                  </div>
                ) : (
                  <article
                    className="notepad-page"
                    data-page-size={pageSetup.pageSize}
                    data-page-orientation={pageSetup.orientation}
                    data-page-background={pageDecoration.backgroundColor}
                    data-page-border-style={pageDecoration.borderStyle ?? "none"}
                    data-section-id={currentSectionId}
                    style={pageSetupStyle(pageSetup)}
                  >
                    <NotepadPageRegionEditor
                      active={activePageRegionTarget?.region === "header"}
                      collaborationBinding={pageRegionBinding}
                      content={headerContent}
                      documentId={activeDocument.id}
                      editable={!readOnly}
                      field={notepadSectionRegionYjsField(headerSourceSectionId, "header", currentPageRegionVariant)}
                      label={i18n.t("notepad.pageRegion.header")}
                      insertPageNumberLabel={i18n.t("notepad.pageField.insertPageNumber")}
                      insertPageCountLabel={i18n.t("notepad.pageField.insertPageCount")}
                      placeholder={i18n.t("notepad.pageRegion.headerPlaceholder")}
                      pageNumber={logicalPageNumbers[currentPageIndex] ?? String(currentPageIndex + 1)}
                      pageCount={pagination.pages.length}
                      focusMode={activePageRegionTarget?.region === "header" ? activePageRegionTarget.focusMode : "editor"}
                      focusRequest={pageRegionFocusRequest}
                      region="header"
                      onUpdate={(document) => updatePageRegion("header", headerSourceSectionId, document, currentPageRegionVariant)}
                    />
                    <div ref={editorHostRef} />
                    <NotepadPageRegionEditor
                      active={activePageRegionTarget?.region === "footer"}
                      collaborationBinding={pageRegionBinding}
                      content={footerContent}
                      documentId={activeDocument.id}
                      editable={!readOnly}
                      field={notepadSectionRegionYjsField(footerSourceSectionId, "footer", currentPageRegionVariant)}
                      label={i18n.t("notepad.pageRegion.footer")}
                      insertPageNumberLabel={i18n.t("notepad.pageField.insertPageNumber")}
                      insertPageCountLabel={i18n.t("notepad.pageField.insertPageCount")}
                      placeholder={i18n.t("notepad.pageRegion.footerPlaceholder")}
                      pageNumber={logicalPageNumbers[currentPageIndex] ?? String(currentPageIndex + 1)}
                      pageCount={pagination.pages.length}
                      focusMode={activePageRegionTarget?.region === "footer" ? activePageRegionTarget.focusMode : "editor"}
                      focusRequest={pageRegionFocusRequest}
                      region="footer"
                      onUpdate={(document) => updatePageRegion("footer", footerSourceSectionId, document, currentPageRegionVariant)}
                    />
                  </article>
                )}
                {noteEntries.length ? (
                  <section className="notepad-notes-region" aria-label={i18n.t("notepad.note.region")}>
                    {(viewMode === "page" ? ["endnote"] as const : ["footnote", "endnote"] as const).map((kind) => {
                      const entries = noteEntries.filter((entry) => entry.noteKind === kind);
                      return entries.length ? (
                        <div className={`notepad-note-collection is-${kind}`} key={kind}>
                          <strong>{i18n.t(kind === "footnote" ? "notepad.note.footnotes" : "notepad.note.endnotes")}</strong>
                          <ol>
                            {entries.map((entry) => (
                              <li key={entry.noteId} value={entry.number}>{entry.noteText}</li>
                            ))}
                          </ol>
                        </div>
                      ) : null;
                    })}
                  </section>
                ) : null}
              </div>
              {reviewOpen ? (
                <aside className="notepad-review-pane" aria-label={i18n.t("notepad.review.pane")}>
                  <div className="notepad-review-header">
                    <strong>{i18n.t("notepad.review.pane")}</strong>
                    <Button minimal icon="cross" aria-label={i18n.t("notepad.review.close")} onClick={() => setReviewOpen(false)} />
                  </div>
                  <section className="notepad-review-compose">
                    <TextArea
                      aria-label={i18n.t("notepad.review.comment")}
                      fill
                      placeholder={i18n.t("notepad.review.commentPlaceholder")}
                      value={commentBody}
                      onChange={(event) => setCommentBody(event.currentTarget.value)}
                    />
                    <Button
                      disabled={!editor?.isEditable || editor.state.selection.empty || !commentBody.trim()}
                      icon="comment"
                      intent="primary"
                      text={i18n.t("notepad.review.addComment")}
                      onClick={addComment}
                    />
                    <span>{i18n.t("notepad.review.selectionHint")}</span>
                  </section>
                  <section className="notepad-review-compose notepad-change-compose">
                    <strong>{i18n.t("notepad.review.trackChanges")}</strong>
                    <TextArea
                      aria-label={i18n.t("notepad.review.replacement")}
                      fill
                      placeholder={i18n.t("notepad.review.replacementPlaceholder")}
                      value={trackedReplacement}
                      onChange={(event) => setTrackedReplacement(event.currentTarget.value)}
                    />
                    <ButtonGroup fill>
                      <Button
                        disabled={!editor?.isEditable || !trackedReplacement}
                        icon="changes"
                        text={i18n.t(editor?.state.selection.empty ? "notepad.review.trackInsertion" : "notepad.review.trackReplacement")}
                        onClick={() => trackChange(false)}
                      />
                      <Button
                        disabled={!editor?.isEditable || editor.state.selection.empty}
                        icon="trash"
                        text={i18n.t("notepad.review.trackDeletion")}
                        onClick={() => trackChange(true)}
                      />
                    </ButtonGroup>
                  </section>
                  <div className="notepad-review-summary">
                    <span>{i18n.t("notepad.review.openCount", { count: commentThreads.filter((thread) => thread.status === "open").length })}</span>
                    <span>{i18n.t("notepad.review.pendingChangeCount", { count: trackedChanges.filter((change) => change.status === "pending").length })}</span>
                  </div>
                  <div className="notepad-review-threads notepad-change-list">
                    <strong>{i18n.t("notepad.review.changes")}</strong>
                    {trackedChanges.map((change) => {
                      const diagnostic = trackedChangeDiagnostics.find((item) => item.changeId === change.changeId);
                      return (
                        <article className={`notepad-review-thread notepad-change-card is-${change.status}`} key={change.changeId}>
                          <button type="button" className="notepad-review-thread-anchor" onClick={() => selectTrackedChange(change.changeId)}>
                            <strong>{change.authorName}</strong>
                            <span>{diagnostic?.status === "tracked" ? i18n.t("notepad.review.goToChange") : i18n.t("notepad.review.detached")}</span>
                          </button>
                          {change.originalText ? <p><del>{change.originalText}</del></p> : null}
                          {change.replacementText ? <p><ins>{change.replacementText}</ins></p> : null}
                          {change.status === "pending" ? (
                            <ButtonGroup fill>
                              <Button intent="success" text={i18n.t("notepad.review.accept")} onClick={() => decideTrackedChange(change.changeId, "accepted")} />
                              <Button intent="danger" text={i18n.t("notepad.review.reject")} onClick={() => decideTrackedChange(change.changeId, "rejected")} />
                            </ButtonGroup>
                          ) : <Tag minimal>{i18n.t(change.status === "accepted" ? "notepad.review.accepted" : "notepad.review.rejected")}</Tag>}
                        </article>
                      );
                    })}
                    {!trackedChanges.length ? <span>{i18n.t("notepad.review.noChanges")}</span> : null}
                  </div>
                  <div className="notepad-review-threads">
                    <strong>{i18n.t("notepad.review.comments")}</strong>
                    {commentThreads.map((thread) => {
                      const diagnostic = commentDiagnostics.find((item) => item.threadId === thread.threadId);
                      return (
                        <article className={`notepad-review-thread is-${thread.status}`} key={thread.threadId}>
                          <button type="button" className="notepad-review-thread-anchor" onClick={() => selectCommentAnchor(thread.threadId)}>
                            <strong>{thread.authorName}</strong>
                            <span>{diagnostic?.status === "anchored" ? i18n.t("notepad.review.goToAnchor") : i18n.t("notepad.review.detached")}</span>
                          </button>
                          <p>{thread.body}</p>
                          {thread.replies.map((reply) => (
                            <div className="notepad-review-reply" key={reply.replyId}>
                              <strong>{reply.authorName}</strong>
                              <p>{reply.body}</p>
                            </div>
                          ))}
                          <TextArea
                            aria-label={i18n.t("notepad.review.replyTo", { name: thread.authorName })}
                            fill
                            placeholder={i18n.t("notepad.review.replyPlaceholder")}
                            value={commentReplyByThread[thread.threadId] ?? ""}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setCommentReplyByThread((current) => ({ ...current, [thread.threadId]: value }));
                            }}
                          />
                          <ButtonGroup fill>
                            <Button disabled={!editor?.isEditable || !(commentReplyByThread[thread.threadId]?.trim())} text={i18n.t("notepad.review.reply")} onClick={() => replyToComment(thread.threadId)} />
                            <Button text={i18n.t(thread.status === "resolved" ? "notepad.review.reopen" : "notepad.review.resolve")} onClick={() => toggleCommentResolved(thread)} />
                          </ButtonGroup>
                        </article>
                      );
                    })}
                    {!commentThreads.length ? <span>{i18n.t("notepad.review.empty")}</span> : null}
                  </div>
                </aside>
              ) : null}
            </div>
    </>
  );
}
