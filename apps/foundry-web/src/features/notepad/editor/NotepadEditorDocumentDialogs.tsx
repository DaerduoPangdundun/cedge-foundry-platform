import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLSelect,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import {
  notepadDocumentPlainText,
  type NotepadLineNumberMode,
  type NotepadPageSize
} from "#shared/notepad";
import type { MessageKey } from "../../../i18n";

import type { NotepadEditorController } from "./useNotepadEditorComposition";
import type { NotepadColumnLayoutDraft } from "./NotepadEditorSupport";

export function NotepadEditorDocumentDialogs({ controller }: { controller: NotepadEditorController }) {
  const {
    i18n,
    editor,
    sortDialogOpen,
    setSortDialogOpen,
    sortDirection,
    setSortDirection,
    pageSetupDialogOpen,
    setPageSetupDialogOpen,
    pageSetupDialogTab,
    setPageSetupDialogTab,
    pageSetupDraft,
    setPageSetupDraft,
    pageSetupError,
    lineNumberDialogOpen,
    setLineNumberDialogOpen,
    lineNumberDraft,
    setLineNumberDraft,
    lineNumberError,
    columnDialogOpen,
    setColumnDialogOpen,
    columnLayoutDraft,
    setColumnLayoutDraft,
    columnLayoutError,
    interchangePreview,
    setInterchangePreview,
    interchangeError,
    setInterchangeError,
    docxPreview,
    setDocxPreview,
    docxError,
    setDocxError,
    pasteSpecialOpen,
    pasteSpecialMode,
    setPasteSpecialMode,
    applyInterchangePreview,
    applyDocxPreview,
    closePasteSpecial,
    applyPasteSpecial,
    applyPageSetupDraft,
    applyLineNumberDraft,
    applyColumnLayoutDraft,
    applySort
  } = controller;

  return (
    <>
<Dialog
              className="notepad-paste-special-dialog"
              isOpen={pasteSpecialOpen}
              title={i18n.t("notepad.ribbon.clipboard.pasteSpecial")}
              onClose={closePasteSpecial}
            >
              <DialogBody>
                <p>{i18n.t("notepad.ribbon.clipboard.pasteAs")}</p>
                <HTMLSelect
                  aria-label={i18n.t("notepad.ribbon.clipboard.pasteAs")}
                  fill
                  value={pasteSpecialMode}
                  onChange={(event) => setPasteSpecialMode(event.currentTarget.value as "formatted" | "plain")}
                >
                  <option value="formatted">{i18n.t("notepad.ribbon.clipboard.formattedText")}</option>
                  <option value="plain">{i18n.t("notepad.ribbon.clipboard.unformattedText")}</option>
                </HTMLSelect>
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={closePasteSpecial} />
                  <Button
                    intent="primary"
                    disabled={!editor?.isEditable}
                    text={i18n.t("notepad.ribbon.clipboard.paste")}
                    onClick={() => void applyPasteSpecial()}
                  />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-interchange-dialog"
              isOpen={Boolean(interchangePreview || interchangeError)}
              title={i18n.t(interchangePreview?.direction === "export"
                ? "notepad.interchange.exportPreview"
                : "notepad.interchange.importPreview")}
              onClose={() => {
                setInterchangePreview(null);
                setInterchangeError(null);
              }}
            >
              <DialogBody>
                {interchangeError ? <Callout intent="danger">{interchangeError}</Callout> : null}
                {interchangePreview ? (
                  <>
                    <div className="notepad-interchange-metadata">
                      <strong>{interchangePreview.fileName}</strong>
                      <Tag minimal>{interchangePreview.format === "markdown" ? "Markdown" : i18n.t("notepad.interchange.plainText")}</Tag>
                      <span>{i18n.t("notepad.interchange.characterCount", { count: interchangePreview.content.length })}</span>
                    </div>
                    {interchangePreview.direction === "import" ? (
                      <Callout intent="warning">{i18n.t("notepad.interchange.replaceWarning")}</Callout>
                    ) : null}
                    {interchangePreview.diagnostics.length ? (
                      <Callout intent="warning">
                        <strong>{i18n.t("notepad.interchange.diagnostics")}</strong>
                        <ul>
                          {interchangePreview.diagnostics.map((diagnostic) => (
                            <li key={diagnostic.code}>{i18n.t(`notepad.interchange.diagnostic.${diagnostic.code}` as MessageKey, { count: diagnostic.count })}</li>
                          ))}
                        </ul>
                      </Callout>
                    ) : <Callout intent="success">{i18n.t("notepad.interchange.noDiagnostics")}</Callout>}
                    <TextArea
                      className="notepad-interchange-preview"
                      fill
                      readOnly
                      rows={14}
                      value={interchangePreview.content.slice(0, 20_000)}
                      aria-label={i18n.t("notepad.interchange.previewContent")}
                    />
                  </>
                ) : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={() => {
                    setInterchangePreview(null);
                    setInterchangeError(null);
                  }} />
                  {interchangePreview ? (
                    <Button
                      intent="primary"
                      disabled={interchangePreview.direction === "import" && !editor?.isEditable}
                      text={i18n.t(interchangePreview.direction === "export"
                        ? "notepad.interchange.download"
                        : "notepad.interchange.replaceDocument")}
                      onClick={applyInterchangePreview}
                    />
                  ) : null}
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-interchange-dialog"
              isOpen={Boolean(docxPreview || docxError)}
              title={i18n.t(docxPreview?.kind === "foundry.notepad.docx.export"
                ? "notepad.docx.exportPreview"
                : "notepad.docx.importPreview")}
              onClose={() => {
                setDocxPreview(null);
                setDocxError(null);
              }}
            >
              <DialogBody>
                {docxError ? <Callout intent="danger">{docxError}</Callout> : null}
                {docxPreview ? (
                  <>
                    <div className="notepad-interchange-metadata">
                      <strong>{docxPreview.fileName}</strong>
                      <Tag minimal>Word DOCX</Tag>
                      {docxPreview.kind === "foundry.notepad.docx.export"
                        ? <span>{i18n.t("notepad.docx.byteCount", { count: docxPreview.byteLength })}</span>
                        : docxPreview.title ? <span>{docxPreview.title}</span> : null}
                    </div>
                    {docxPreview.kind === "foundry.notepad.docx.import-preview" ? (
                      <Callout intent="warning">{i18n.t("notepad.docx.replaceWarning")}</Callout>
                    ) : null}
                    {docxPreview.diagnostics.length ? (
                      <Callout intent="warning">
                        <strong>{i18n.t("notepad.interchange.diagnostics")}</strong>
                        <ul>
                          {docxPreview.diagnostics.map((diagnostic) => (
                            <li key={diagnostic.code}>{i18n.t(`notepad.docx.diagnostic.${diagnostic.code}` as MessageKey, { count: diagnostic.count })}</li>
                          ))}
                        </ul>
                      </Callout>
                    ) : <Callout intent="success">{i18n.t("notepad.docx.noDiagnostics")}</Callout>}
                    {docxPreview.kind === "foundry.notepad.docx.import-preview" ? (
                      <TextArea
                        className="notepad-interchange-preview"
                        fill
                        readOnly
                        rows={14}
                        value={notepadDocumentPlainText(docxPreview.document).slice(0, 20_000)}
                        aria-label={i18n.t("notepad.docx.previewContent")}
                      />
                    ) : (
                      <Callout>{i18n.t("notepad.docx.exportReady")}</Callout>
                    )}
                  </>
                ) : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={() => {
                    setDocxPreview(null);
                    setDocxError(null);
                  }} />
                  {docxPreview ? (
                    <Button
                      intent="primary"
                      disabled={docxPreview.kind === "foundry.notepad.docx.import-preview" && !editor?.isEditable}
                      text={i18n.t(docxPreview.kind === "foundry.notepad.docx.export"
                        ? "notepad.docx.download"
                        : "notepad.docx.replaceDocument")}
                      onClick={applyDocxPreview}
                    />
                  ) : null}
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-sort-dialog"
              isOpen={sortDialogOpen}
              title={i18n.t("notepad.sort.title")}
              onClose={() => setSortDialogOpen(false)}
            >
              <DialogBody>
                <p>{i18n.t("notepad.sort.description")}</p>
                <div className="notepad-sort-direction" role="group" aria-label={i18n.t("notepad.sort.direction")}>
                  <Button
                    active={sortDirection === "ascending"}
                    icon="sort-asc"
                    text={i18n.t("notepad.sort.ascending")}
                    onClick={() => setSortDirection("ascending")}
                  />
                  <Button
                    active={sortDirection === "descending"}
                    icon="sort-desc"
                    text={i18n.t("notepad.sort.descending")}
                    onClick={() => setSortDirection("descending")}
                  />
                </div>
                <span className="notepad-sort-hint">{i18n.t("notepad.sort.preserveHint")}</span>
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.sort.cancel")} onClick={() => setSortDialogOpen(false)} />
                  <Button intent="primary" text={i18n.t("notepad.sort.apply")} onClick={applySort} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-column-dialog"
              isOpen={columnDialogOpen}
              title={i18n.t("notepad.columns.title")}
              onClose={() => setColumnDialogOpen(false)}
            >
              <DialogBody>
                <p>{i18n.t("notepad.columns.description")}</p>
                <div className="notepad-column-dialog-grid">
                  <label className="notepad-column-dialog-field">
                    <span>{i18n.t("notepad.columns.countLabel")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.columns.countLabel")}
                      fill
                      value={String(columnLayoutDraft.count)}
                      onChange={(event) => {
                        const count = Number(event.currentTarget.value) as 1 | 2 | 3;
                        setColumnLayoutDraft((current) => ({
                          ...current,
                          count,
                          separator: count === 1 ? false : current.separator,
                          widthsPct: count === 1 ? ["100", "", ""]
                            : count === 2 ? ["50", "50", ""] : ["33", "34", "33"]
                        }));
                      }}
                    >
                      {[1, 2, 3].map((count) => (
                        <option key={count} value={count}>{i18n.t("notepad.columns.count", { count })}</option>
                      ))}
                    </HTMLSelect>
                  </label>
                  <label className="notepad-column-dialog-field">
                    <span>{i18n.t("notepad.columns.widthPreset")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.columns.widthPreset")}
                      disabled={columnLayoutDraft.count === 1}
                      fill
                      value={columnLayoutDraft.widthPreset}
                      onChange={(event) => {
                        const widthPreset = event.currentTarget.value as NotepadColumnLayoutDraft["widthPreset"];
                        setColumnLayoutDraft((current) => ({ ...current, widthPreset }));
                      }}
                    >
                      <option value="equal">{i18n.t("notepad.columns.equal")}</option>
                      <option value="leftNarrow">{i18n.t("notepad.columns.leftNarrow")}</option>
                      <option value="rightNarrow">{i18n.t("notepad.columns.rightNarrow")}</option>
                      <option value="custom">{i18n.t("notepad.columns.customWidths")}</option>
                    </HTMLSelect>
                  </label>
                  <label className="notepad-column-dialog-field">
                    <span>{i18n.t("notepad.columns.gap")}</span>
                    <InputGroup
                      aria-label={i18n.t("notepad.columns.gap")}
                      disabled={columnLayoutDraft.count === 1}
                      inputMode="decimal"
                      min={5}
                      max={30}
                      step={0.5}
                      type="number"
                      value={columnLayoutDraft.gapMm}
                      onChange={(event) => {
                        const gapMm = event.currentTarget.value;
                        setColumnLayoutDraft((current) => ({ ...current, gapMm }));
                      }}
                    />
                  </label>
                </div>
                {columnLayoutDraft.count > 1 && columnLayoutDraft.widthPreset === "custom" ? (
                  <div className="notepad-column-width-grid">
                    {Array.from({ length: columnLayoutDraft.count }, (_, index) => (
                      <label className="notepad-column-dialog-field" key={index}>
                        <span>{i18n.t("notepad.columns.widthPercent", { column: index + 1 })}</span>
                        <InputGroup
                          aria-label={i18n.t("notepad.columns.widthPercent", { column: index + 1 })}
                          inputMode="numeric"
                          min={15}
                          max={70}
                          step={1}
                          type="number"
                          value={columnLayoutDraft.widthsPct[index]}
                          onChange={(event) => {
                            const value = event.currentTarget.value;
                            setColumnLayoutDraft((current) => {
                              const widthsPct = [...current.widthsPct] as [string, string, string];
                              widthsPct[index] = value;
                              return { ...current, widthsPct };
                            });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
                <Checkbox
                  checked={columnLayoutDraft.separator}
                  disabled={columnLayoutDraft.count === 1}
                  label={i18n.t("notepad.columns.separator")}
                  onChange={(event) => {
                    const separator = event.currentTarget.checked;
                    setColumnLayoutDraft((current) => ({ ...current, separator }));
                  }}
                />
                {columnLayoutError ? <Callout intent="danger">{columnLayoutError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={() => setColumnDialogOpen(false)} />
                  <Button intent="primary" text={i18n.t("notepad.columns.apply")} onClick={applyColumnLayoutDraft} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-line-number-dialog"
              isOpen={lineNumberDialogOpen}
              title={i18n.t("notepad.lineNumbers.title")}
              onClose={() => setLineNumberDialogOpen(false)}
            >
              <DialogBody>
                <p>{i18n.t("notepad.lineNumbers.description")}</p>
                <div className="notepad-line-number-grid">
                  <label className="notepad-line-number-field notepad-line-number-field-wide">
                    <span>{i18n.t("notepad.lineNumbers.mode")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.lineNumbers.mode")}
                      fill
                      value={lineNumberDraft.mode}
                      onChange={(event) => {
                        const mode = event.currentTarget.value as NotepadLineNumberMode;
                        setLineNumberDraft((current) => ({ ...current, mode }));
                      }}
                    >
                      <option value="none">{i18n.t("notepad.lineNumbers.none")}</option>
                      <option value="continuous">{i18n.t("notepad.lineNumbers.continuous")}</option>
                      <option value="restartPage">{i18n.t("notepad.lineNumbers.restartPage")}</option>
                      <option value="restartSection">{i18n.t("notepad.lineNumbers.restartSection")}</option>
                    </HTMLSelect>
                  </label>
                  {(["startAt", "countBy", "distanceMm"] as const).map((field) => (
                    <label className="notepad-line-number-field" key={field}>
                      <span>{i18n.t(`notepad.lineNumbers.${field}` as MessageKey)}</span>
                      <InputGroup
                        aria-label={i18n.t(`notepad.lineNumbers.${field}` as MessageKey)}
                        disabled={lineNumberDraft.mode === "none"}
                        inputMode="decimal"
                        min={field === "distanceMm" ? 0 : 1}
                        max={field === "startAt" ? 9999 : field === "countBy" ? 100 : 20}
                        step={field === "distanceMm" ? 0.5 : 1}
                        type="number"
                        value={lineNumberDraft[field]}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setLineNumberDraft((current) => ({ ...current, [field]: value }));
                        }}
                      />
                    </label>
                  ))}
                </div>
                <span className="notepad-line-number-hint">{i18n.t("notepad.lineNumbers.distanceUnit")}</span>
                {lineNumberError ? <Callout intent="danger">{lineNumberError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={() => setLineNumberDialogOpen(false)} />
                  <Button intent="primary" text={i18n.t("notepad.lineNumbers.apply")} onClick={applyLineNumberDraft} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-page-setup-dialog"
              isOpen={pageSetupDialogOpen}
              title={i18n.t("notepad.pageSetup")}
              onClose={() => setPageSetupDialogOpen(false)}
            >
              <DialogBody>
                <div className="notepad-page-setup-dialog-tabs" role="tablist" aria-label={i18n.t("notepad.pageSetup")}>
                  <Button
                    active={pageSetupDialogTab === "margins"}
                    aria-selected={pageSetupDialogTab === "margins"}
                    role="tab"
                    text={i18n.t("notepad.pageSetup.margins")}
                    onClick={() => setPageSetupDialogTab("margins")}
                  />
                  <Button
                    active={pageSetupDialogTab === "paper"}
                    aria-selected={pageSetupDialogTab === "paper"}
                    role="tab"
                    text={i18n.t("notepad.pageSetup.paper")}
                    onClick={() => setPageSetupDialogTab("paper")}
                  />
                  <Button
                    active={pageSetupDialogTab === "layout"}
                    aria-selected={pageSetupDialogTab === "layout"}
                    role="tab"
                    text={i18n.t("notepad.ribbon.layout")}
                    onClick={() => setPageSetupDialogTab("layout")}
                  />
                </div>
                {pageSetupDialogTab === "margins" ? (
                  <div className="notepad-page-setup-dialog-content">
                    <p>{i18n.t("notepad.pageSetup.customMargins.description")}</p>
                    <div className="notepad-page-margin-grid">
                      {(["top", "bottom", "left", "right"] as const).map((field) => (
                        <label className="notepad-page-margin-field" key={field}>
                          <span>{i18n.t(`notepad.pageSetup.customMargins.${field}` as MessageKey)}</span>
                          <InputGroup
                            aria-label={i18n.t(`notepad.pageSetup.customMargins.${field}` as MessageKey)}
                            inputMode="decimal"
                            min={0}
                            max={500}
                            step={0.1}
                            type="number"
                            value={pageSetupDraft[field]}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setPageSetupDraft((current) => ({ ...current, [field]: value }));
                            }}
                          />
                        </label>
                      ))}
                      <label className="notepad-page-margin-field">
                        <span>{i18n.t("notepad.pageSetup.customMargins.gutter")}</span>
                        <InputGroup
                          aria-label={i18n.t("notepad.pageSetup.customMargins.gutter")}
                          inputMode="decimal"
                          min={0}
                          max={30}
                          step={0.5}
                          type="number"
                          value={pageSetupDraft.gutter}
                          onChange={(event) => {
                            const gutter = event.currentTarget.value;
                            setPageSetupDraft((current) => ({ ...current, gutter }));
                          }}
                        />
                      </label>
                    </div>
                    <Checkbox
                      checked={pageSetupDraft.mirror}
                      label={i18n.t("notepad.pageSetup.mirrorMargins")}
                      onChange={(event) => {
                        const mirror = event.currentTarget.checked;
                        setPageSetupDraft((current) => ({ ...current, mirror }));
                      }}
                    />
                    <fieldset className="notepad-page-setup-orientation">
                      <legend>{i18n.t("notepad.pageSetup.orientation")}</legend>
                      <Button
                        active={pageSetupDraft.orientation === "portrait"}
                        icon="page-layout"
                        text={i18n.t("notepad.pageSetup.orientation.portrait")}
                        onClick={() => setPageSetupDraft((current) => ({ ...current, orientation: "portrait" }))}
                      />
                      <Button
                        active={pageSetupDraft.orientation === "landscape"}
                        icon="rotate-page"
                        text={i18n.t("notepad.pageSetup.orientation.landscape")}
                        onClick={() => setPageSetupDraft((current) => ({ ...current, orientation: "landscape" }))}
                      />
                    </fieldset>
                    <span className="notepad-page-margin-unit">{i18n.t("notepad.pageSetup.customMargins.unit")}</span>
                  </div>
                ) : pageSetupDialogTab === "paper" ? (
                  <div className="notepad-page-setup-dialog-content">
                    <label className="notepad-page-setup-paper-field">
                      <span>{i18n.t("notepad.pageSetup.paper")}</span>
                      <HTMLSelect
                        aria-label={i18n.t("notepad.pageSetup.paper")}
                        fill
                        value={pageSetupDraft.pageSize}
                        onChange={(event) => {
                          const pageSize = event.currentTarget.value as NotepadPageSize;
                          setPageSetupDraft((current) => ({ ...current, pageSize }));
                        }}
                      >
                        <option value="A3">A3 (297 × 420 mm)</option>
                        <option value="A4">A4 (210 × 297 mm)</option>
                        <option value="A5">A5 (148 × 210 mm)</option>
                        <option value="B4Jis">B4 (JIS) (257 × 364 mm)</option>
                        <option value="B5Jis">B5 (JIS) (182 × 257 mm)</option>
                        <option value="Letter">{i18n.t("notepad.pageSetup.paper.letter")} (8.5 × 11 in)</option>
                        <option value="Legal">{i18n.t("notepad.pageSetup.paper.legal")} (8.5 × 14 in)</option>
                        <option value="Executive">{i18n.t("notepad.pageSetup.paper.executive")} (7.25 × 10.5 in)</option>
                        <option value="Custom">{i18n.t("notepad.pageSetup.paper.custom")}</option>
                      </HTMLSelect>
                    </label>
                    {pageSetupDraft.pageSize === "Custom" ? (
                      <div className="notepad-page-setup-custom-paper-grid">
                        {(["customWidth", "customHeight"] as const).map((field) => (
                          <label className="notepad-page-setup-paper-field" key={field}>
                            <span>{i18n.t(field === "customWidth"
                              ? "notepad.pageSetup.paper.customWidth"
                              : "notepad.pageSetup.paper.customHeight")}</span>
                            <InputGroup
                              aria-label={i18n.t(field === "customWidth"
                                ? "notepad.pageSetup.paper.customWidth"
                                : "notepad.pageSetup.paper.customHeight")}
                              inputMode="decimal"
                              min={100}
                              max={1000}
                              step={0.1}
                              type="number"
                              value={pageSetupDraft[field]}
                              onChange={(event) => {
                                const value = event.currentTarget.value;
                                setPageSetupDraft((current) => ({ ...current, [field]: value }));
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    ) : null}
                    <span className="notepad-page-margin-unit">{i18n.t("notepad.pageSetup.customMargins.unit")}</span>
                  </div>
                ) : (
                  <div className="notepad-page-setup-dialog-content">
                    <fieldset className="notepad-page-setup-header-footer">
                      <legend>{i18n.t("notepad.ribbon.insert.headerFooter")}</legend>
                      <Checkbox
                        checked={pageSetupDraft.differentOddEven}
                        label={i18n.t("notepad.ribbon.section.differentOddEven")}
                        onChange={(event) => {
                          const differentOddEven = event.currentTarget.checked;
                          setPageSetupDraft((current) => ({ ...current, differentOddEven }));
                        }}
                      />
                      <Checkbox
                        checked={pageSetupDraft.differentFirstPage}
                        label={i18n.t("notepad.ribbon.section.differentFirstPage")}
                        onChange={(event) => {
                          const differentFirstPage = event.currentTarget.checked;
                          setPageSetupDraft((current) => ({ ...current, differentFirstPage }));
                        }}
                      />
                    </fieldset>
                    <div className="notepad-page-setup-region-distance-grid">
                      {(["headerDistance", "footerDistance"] as const).map((field) => (
                        <label className="notepad-page-setup-paper-field" key={field}>
                          <span>{i18n.t(field === "headerDistance"
                            ? "notepad.pageSetup.layout.headerDistance"
                            : "notepad.pageSetup.layout.footerDistance")}</span>
                          <InputGroup
                            aria-label={i18n.t(field === "headerDistance"
                              ? "notepad.pageSetup.layout.headerDistance"
                              : "notepad.pageSetup.layout.footerDistance")}
                            inputMode="decimal"
                            min={0}
                            max={50}
                            step={0.1}
                            type="number"
                            value={pageSetupDraft[field]}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              setPageSetupDraft((current) => ({ ...current, [field]: value }));
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <span className="notepad-page-margin-unit">{i18n.t("notepad.pageSetup.customMargins.unit")}</span>
                  </div>
                )}
                {pageSetupError ? <Callout intent="danger">{pageSetupError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.interchange.cancel")} onClick={() => setPageSetupDialogOpen(false)} />
                  <Button
                    intent="primary"
                    text={i18n.t("notepad.pageSetup.customMargins.apply")}
                    onClick={applyPageSetupDraft}
                  />
                </>
              )} />
            </Dialog>
      
    </>
  );
}
