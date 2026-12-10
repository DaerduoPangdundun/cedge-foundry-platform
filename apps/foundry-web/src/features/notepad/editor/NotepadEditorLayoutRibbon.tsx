import {
  Button,
  ButtonGroup,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import {
  NOTEPAD_ROOT_SECTION_ID,
  type NotepadDropCapMode,
  type NotepadHeadingNumberingStyle,
  type NotepadPageBackgroundColor,
  type NotepadPageBorderColor,
  type NotepadPageBorderStyle,
  type NotepadPageNumberFormat,
  type NotepadLineNumberMode,
  type NotepadWatermarkColor,
  type NotepadWatermarkLayout,
  type NotepadLineBreakMode,
  type NotepadHyphenationMode,
  type NotepadImageWrapStyle,
  type NotepadTextWrapStyle,
  type NotepadCjkPunctuationSpacingMode,
  type NotepadCjkTextAutospaceMode,
  type NotepadCjkLineBreakRule,
  type NotepadPageSize,
  type NotepadTabStopAlignment,
  type NotepadTabStopLeader
} from "#shared/notepad";
import type { MessageKey } from "../../../i18n";
import type { NotepadEditorController } from "./useNotepadEditorComposition";

export function NotepadEditorLayoutRibbon({ controller }: { controller: NotepadEditorController }) {
  const {
    i18n,
    editor,
    editorState,
    ribbonTab,
    tabStopAlignment,
    setTabStopAlignment,
    tabStopLeader,
    setTabStopLeader,
    updateSelectedImage,
    readOnly,
    currentSectionId,
    pageSetup,
    pageRegionOptions,
    currentPageRegionVariant,
    headerLinked,
    footerLinked,
    marginPreset,
    columnMenuValue,
    pageDecoration,
    pageNumbering,
    lineNumbering,
    headingNumbering,
    updateParagraphFormat,
    openParagraphDialog,
    updateDropCap,
    updateTextFlow,
    rememberTextFormatSelection,
    updatePageSetup,
    updatePageDecoration,
    updatePageNumbering,
    updatePaperSize,
    updateWatermark,
    togglePageRegionLink,
    updatePageRegionOptions,
    insertLayoutBreak,
    deleteSelectedColumnBreak,
    deleteSelectedSectionBreak,
    applyMarginPreset,
    openPageSetupDialog,
    openLineNumberDialog,
    applyColumnMenuPreset,
    updateHeadingNumbering,
    RibbonGroup,
    ParagraphFormatSelect,
    ParagraphFormatNumberInput
  } = controller;
  if (!editor) return null;
  return (
    <>
                    {ribbonTab === "layout" ? (
                      <>
                        <RibbonGroup className="notepad-ribbon-group--layout-margins" label={i18n.t("notepad.pageSetup.margins")}>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.pageSetup.margins")}
                            disabled={readOnly}
                            minimal
                            value={marginPreset}
                            onChange={(event) => {
                              const value = event.currentTarget.value;
                              if (value === "custom") openPageSetupDialog("margins");
                              else applyMarginPreset(value as "normal" | "narrow" | "wide");
                            }}
                          >
                            <option value="normal">{i18n.t("notepad.pageSetup.marginPreset.normal")}</option>
                            <option value="narrow">{i18n.t("notepad.pageSetup.marginPreset.narrow")}</option>
                            <option value="wide">{i18n.t("notepad.pageSetup.marginPreset.wide")}</option>
                            <option value="custom">{i18n.t("notepad.pageSetup.customMargins.open")}</option>
                          </HTMLSelect>
                          <Button
                            className="notepad-page-setup-dialog-launcher"
                            disabled={readOnly}
                            minimal
                            small
                            text="↘"
                            aria-label={i18n.t("notepad.pageSetup")}
                            title={i18n.t("notepad.pageSetup")}
                            onClick={() => openPageSetupDialog("margins")}
                          />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--layout-orientation" label={i18n.t("notepad.pageSetup.orientation")}>
                          <ButtonGroup minimal>
                            <Button active={pageSetup.orientation === "portrait"} disabled={readOnly} icon="page-layout" text={i18n.t("notepad.pageSetup.orientation.portrait")} onClick={() => updatePageSetup({ orientation: "portrait" })} />
                            <Button active={pageSetup.orientation === "landscape"} disabled={readOnly} icon="rotate-page" text={i18n.t("notepad.pageSetup.orientation.landscape")} onClick={() => updatePageSetup({ orientation: "landscape" })} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--layout-paper" label={i18n.t("notepad.pageSetup.paper")}>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.pageSetup.paper")}
                            disabled={readOnly}
                            minimal
                            value={pageSetup.pageSize}
                            onChange={(event) => updatePaperSize(event.currentTarget.value as NotepadPageSize)}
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
                          {pageSetup.pageSize === "Custom" ? (
                            <div className="notepad-custom-paper-controls">
                              <InputGroup
                                aria-label={i18n.t("notepad.pageSetup.paper.customWidth")}
                                disabled={readOnly}
                                min={100}
                                max={1000}
                                step={0.1}
                                type="number"
                                value={String(pageSetup.customWidthMm ?? 210)}
                                onChange={(event) => {
                                  const customWidthMm = Number(event.currentTarget.value);
                                  if (customWidthMm >= 100 && customWidthMm <= 1000
                                    && Math.abs(customWidthMm * 10 - Math.round(customWidthMm * 10)) < 1e-9) {
                                    updatePageSetup({ customWidthMm });
                                  }
                                }}
                              />
                              <InputGroup
                                aria-label={i18n.t("notepad.pageSetup.paper.customHeight")}
                                disabled={readOnly}
                                min={100}
                                max={1000}
                                step={0.1}
                                type="number"
                                value={String(pageSetup.customHeightMm ?? 297)}
                                onChange={(event) => {
                                  const customHeightMm = Number(event.currentTarget.value);
                                  if (customHeightMm >= 100 && customHeightMm <= 1000
                                    && Math.abs(customHeightMm * 10 - Math.round(customHeightMm * 10)) < 1e-9) {
                                    updatePageSetup({ customHeightMm });
                                  }
                                }}
                              />
                            </div>
                          ) : null}
                        </RibbonGroup>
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
                        <RibbonGroup label={i18n.t("notepad.pageNumbering.group")}>
                          <div className="notepad-page-numbering-controls">
                            <HTMLSelect
                              aria-label={i18n.t("notepad.pageNumbering.format")}
                              disabled={readOnly}
                              minimal
                              value={pageNumbering.format}
                              onChange={(event) => updatePageNumbering({ format: event.currentTarget.value as NotepadPageNumberFormat })}
                            >
                              <option value="decimal">1, 2, 3</option>
                              <option value="lowerRoman">i, ii, iii</option>
                              <option value="upperRoman">I, II, III</option>
                              <option value="cjk">一, 二, 三</option>
                            </HTMLSelect>
                            <InputGroup
                              aria-label={i18n.t("notepad.pageNumbering.startAt")}
                              disabled={readOnly || (currentSectionId !== NOTEPAD_ROOT_SECTION_ID && !pageNumbering.restart)}
                              min={1}
                              max={9999}
                              type="number"
                              value={String(pageNumbering.startAt)}
                              onChange={(event) => {
                                const startAt = Number(event.currentTarget.value);
                                if (Number.isInteger(startAt) && startAt >= 1 && startAt <= 9999) updatePageNumbering({ startAt });
                              }}
                            />
                            <Button
                              active={pageNumbering.restart}
                              disabled={readOnly || currentSectionId === NOTEPAD_ROOT_SECTION_ID}
                              icon="reset"
                              text={i18n.t("notepad.pageNumbering.restart")}
                              onClick={() => updatePageNumbering({ restart: !pageNumbering.restart })}
                            />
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
                            <HTMLSelect
                              aria-label={i18n.t("notepad.watermark.size")}
                              disabled={readOnly || !pageSetup.watermark}
                              minimal
                              value={String(pageSetup.watermark?.fontSizePt ?? 48)}
                              onChange={(event) => updateWatermark({ fontSizePt: Number(event.currentTarget.value) })}
                            >
                              {[24, 36, 48, 60, 72].map((size) => <option key={size} value={size}>{size} pt</option>)}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.watermark.opacity")}
                              disabled={readOnly || !pageSetup.watermark}
                              minimal
                              value={String(pageSetup.watermark?.opacity ?? 0.15)}
                              onChange={(event) => updateWatermark({ opacity: Number(event.currentTarget.value) })}
                            >
                              {[0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map((opacity) => <option key={opacity} value={opacity}>{Math.round(opacity * 100)}%</option>)}
                            </HTMLSelect>
                            <Button
                              disabled={readOnly || !pageSetup.watermark}
                              icon="trash"
                              text={i18n.t("notepad.watermark.clear")}
                              onClick={() => updatePageSetup({ watermark: undefined })}
                            />
                          </div>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--layout-columns" label={i18n.t("notepad.columns.group")}>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.columns.group")}
                            disabled={readOnly}
                            minimal
                            value={columnMenuValue}
                            onChange={(event) => applyColumnMenuPreset(event.currentTarget.value)}
                          >
                            <option value="one">{i18n.t("notepad.columns.one")}</option>
                            <option value="two">{i18n.t("notepad.columns.two")}</option>
                            <option value="three">{i18n.t("notepad.columns.three")}</option>
                            <option value="left">{i18n.t("notepad.columns.left")}</option>
                            <option value="right">{i18n.t("notepad.columns.right")}</option>
                            {columnMenuValue === "custom" ? (
                              <option disabled value="custom">{i18n.t("notepad.columns.custom")}</option>
                            ) : null}
                            <option value="more">{i18n.t("notepad.columns.more")}</option>
                          </HTMLSelect>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.dropCap.group")}>
                          <ButtonGroup minimal>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.dropCap.mode")}
                              disabled={readOnly || !editorState.dropCapAvailable}
                              value={editorState.dropCapMode ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateDropCap((event.currentTarget.value || null) as NotepadDropCapMode | null)}
                            >
                              <option value="">{i18n.t("notepad.dropCap.none")}</option>
                              <option value="dropped">{i18n.t("notepad.dropCap.dropped")}</option>
                              <option value="inMargin">{i18n.t("notepad.dropCap.inMargin")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.dropCap.lines")}
                              disabled={readOnly || !editorState.dropCapMode}
                              value={String(editorState.dropCapLines ?? 3)}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateDropCap(editorState.dropCapMode, Number(event.currentTarget.value))}
                            >
                              {[2, 3, 4, 5].map((lines) => <option key={lines} value={lines}>{lines}</option>)}
                            </HTMLSelect>
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--text-flow" label={i18n.t("notepad.textFlow.group")}>
                          <ButtonGroup minimal>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.lineBreak")}
                              disabled={readOnly || !editorState.paragraphStyleAvailable}
                              value={editorState.lineBreakMode ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextFlow({ lineBreakMode: (event.currentTarget.value || null) as NotepadLineBreakMode | null })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.inherit")}</option>
                              <option value="standard">{i18n.t("notepad.textFlow.standard")}</option>
                              <option value="keepWords">{i18n.t("notepad.textFlow.keepWords")}</option>
                              <option value="breakAnywhere">{i18n.t("notepad.textFlow.breakAnywhere")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.hyphenation")}
                              disabled={readOnly || !editorState.paragraphStyleAvailable}
                              value={editorState.hyphenation ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextFlow({ hyphenation: (event.currentTarget.value || null) as NotepadHyphenationMode | null })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.inherit")}</option>
                              <option value="none">{i18n.t("notepad.textFlow.hyphenationNone")}</option>
                              <option value="auto">{i18n.t("notepad.textFlow.hyphenationAuto")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.wrapStyle")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.textWrapStyle ?? ""}
                              onChange={(event) => updateTextFlow({
                                textWrapStyle: (event.currentTarget.value || null) as NotepadTextWrapStyle | null
                              })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.wrapDefault")}</option>
                              <option value="auto">{i18n.t("notepad.textFlow.wrapAuto")}</option>
                              <option value="balance">{i18n.t("notepad.textFlow.wrapBalance")}</option>
                              <option value="pretty">{i18n.t("notepad.textFlow.wrapPretty")}</option>
                              <option value="stable">{i18n.t("notepad.textFlow.wrapStable")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.cjkPunctuationSpacing")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.cjkPunctuationSpacing ?? ""}
                              onChange={(event) => updateTextFlow({
                                cjkPunctuationSpacing: (event.currentTarget.value || null) as NotepadCjkPunctuationSpacingMode | null
                              })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.inherit")}</option>
                              <option value="normal">{i18n.t("notepad.textFlow.cjkPunctuationNormal")}</option>
                              <option value="trimStart">{i18n.t("notepad.textFlow.cjkPunctuationTrimStart")}</option>
                              <option value="spaceAll">{i18n.t("notepad.textFlow.cjkPunctuationSpaceAll")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.cjkTextAutospace")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.cjkTextAutospace ?? ""}
                              onChange={(event) => updateTextFlow({
                                cjkTextAutospace: (event.currentTarget.value || null) as NotepadCjkTextAutospaceMode | null
                              })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.inherit")}</option>
                              <option value="normal">{i18n.t("notepad.textFlow.cjkAutospaceNormal")}</option>
                              <option value="none">{i18n.t("notepad.textFlow.cjkAutospaceNone")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.textFlow.cjkLineBreakRule")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.cjkLineBreakRule ?? ""}
                              onChange={(event) => updateTextFlow({
                                cjkLineBreakRule: (event.currentTarget.value || null) as NotepadCjkLineBreakRule | null
                              })}
                            >
                              <option value="">{i18n.t("notepad.textFlow.inherit")}</option>
                              <option value="auto">{i18n.t("notepad.textFlow.cjkLineBreakAuto")}</option>
                              <option value="loose">{i18n.t("notepad.textFlow.cjkLineBreakLoose")}</option>
                              <option value="normal">{i18n.t("notepad.textFlow.cjkLineBreakNormal")}</option>
                              <option value="strict">{i18n.t("notepad.textFlow.cjkLineBreakStrict")}</option>
                            </HTMLSelect>
                            <Button
                              disabled={readOnly || (!editorState.lineBreakMode && !editorState.hyphenation && !editorState.textWrapStyle
                                && !editorState.cjkPunctuationSpacing && !editorState.cjkTextAutospace && !editorState.cjkLineBreakRule)}
                              icon="reset"
                              aria-label={i18n.t("notepad.textFlow.clear")}
                              onClick={() => editor.chain().focus().clearNotepadTextFlow().run()}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--layout-breaks" label={i18n.t("notepad.ribbon.group.breaks")}>
                          <ButtonGroup minimal>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.lineNumbers.group")}
                              disabled={readOnly}
                              minimal
                              value={lineNumbering.mode}
                              onChange={(event) => {
                                const value = event.currentTarget.value;
                                if (value === "options") openLineNumberDialog();
                                else updatePageSetup({
                                  lineNumbering: {
                                    ...lineNumbering,
                                    mode: value as NotepadLineNumberMode
                                  }
                                });
                              }}
                            >
                              <option value="none">{i18n.t("notepad.lineNumbers.none")}</option>
                              <option value="continuous">{i18n.t("notepad.lineNumbers.continuous")}</option>
                              <option value="restartPage">{i18n.t("notepad.lineNumbers.restartPage")}</option>
                              <option value="restartSection">{i18n.t("notepad.lineNumbers.restartSection")}</option>
                              <option value="options">{i18n.t("notepad.lineNumbers.options")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.group.breaks")}
                              disabled={readOnly}
                              minimal
                              value=""
                              onChange={(event) => insertLayoutBreak(event.currentTarget.value as "page" | "column" | "nextPage" | "continuous" | "oddPage" | "evenPage")}
                            >
                              <option disabled value="">{i18n.t("notepad.ribbon.group.breaks")}</option>
                              <option value="page">{i18n.t("notepad.block.insert.pageBreak")}</option>
                              <option value="column">{i18n.t("notepad.block.insert.columnBreak")}</option>
                              <option value="nextPage">{i18n.t("notepad.ribbon.section.nextPage")}</option>
                              <option value="continuous">{i18n.t("notepad.ribbon.section.continuous")}</option>
                              <option value="oddPage">{i18n.t("notepad.ribbon.section.oddPage")}</option>
                              <option value="evenPage">{i18n.t("notepad.ribbon.section.evenPage")}</option>
                            </HTMLSelect>
                            <Button disabled={readOnly || !editorState.columnBreak} icon="remove" text={i18n.t("notepad.ribbon.deleteColumnBreak")} onClick={deleteSelectedColumnBreak} />
                            <Button disabled={readOnly || !editorState.sectionBreak} icon="remove" text={i18n.t("notepad.ribbon.deleteSectionBreak")} onClick={deleteSelectedSectionBreak} />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.ribbon.group.sectionRegions")}>
                          <ButtonGroup minimal>
                            <Button
                              active={pageRegionOptions.differentFirstPage}
                              disabled={readOnly}
                              icon="document"
                              text={i18n.t("notepad.ribbon.section.differentFirstPage")}
                              onClick={() => updatePageRegionOptions({ differentFirstPage: !pageRegionOptions.differentFirstPage })}
                            />
                            <Button
                              active={pageRegionOptions.differentOddEven}
                              disabled={readOnly}
                              icon="swap-horizontal"
                              text={i18n.t("notepad.ribbon.section.differentOddEven")}
                              onClick={() => updatePageRegionOptions({ differentOddEven: !pageRegionOptions.differentOddEven })}
                            />
                            <Button
                              active={headerLinked}
                              disabled={readOnly || currentSectionId === NOTEPAD_ROOT_SECTION_ID}
                              icon="link"
                              text={i18n.t("notepad.ribbon.section.linkHeader")}
                              onClick={() => togglePageRegionLink("header", currentPageRegionVariant)}
                            />
                            <Button
                              active={footerLinked}
                              disabled={readOnly || currentSectionId === NOTEPAD_ROOT_SECTION_ID}
                              icon="link"
                              text={i18n.t("notepad.ribbon.section.linkFooter")}
                              onClick={() => togglePageRegionLink("footer", currentPageRegionVariant)}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup label={i18n.t("notepad.headingNumbering.group")}>
                          <ButtonGroup minimal>
                            <Button
                              active={headingNumbering.enabled}
                              disabled={readOnly}
                              icon="numbered-list"
                              text={i18n.t("notepad.headingNumbering.enabled")}
                              onClick={() => updateHeadingNumbering({ enabled: !headingNumbering.enabled })}
                            />
                            <HTMLSelect
                              aria-label={i18n.t("notepad.headingNumbering.style")}
                              disabled={readOnly}
                              minimal
                              value={headingNumbering.style}
                              onChange={(event) => updateHeadingNumbering({ style: event.currentTarget.value as NotepadHeadingNumberingStyle })}
                            >
                              <option value="decimal">1 / 1.1 / 1.1.1</option>
                              <option value="cjk">一 / 一、一 / 一、一、一</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.headingNumbering.maxLevel")}
                              disabled={readOnly}
                              minimal
                              value={String(headingNumbering.maxLevel)}
                              onChange={(event) => updateHeadingNumbering({ maxLevel: Number(event.currentTarget.value) as 1 | 2 | 3 })}
                            >
                              {[1, 2, 3].map((level) => <option key={level} value={level}>H1–H{level}</option>)}
                            </HTMLSelect>
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--layout-paragraph" label={i18n.t("notepad.ribbon.group.paragraph")}>
                          <div className="notepad-paragraph-format-controls">
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.lineSpacingMode")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.lineSpacingMode ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateParagraphFormat(event.currentTarget.value === "exact"
                                ? { lineSpacingMode: "exact", exactLineSpacingPt: editorState.exactLineSpacingPt ?? 18 }
                                : { lineSpacingMode: null, exactLineSpacingPt: null, lineSpacing: editorState.lineSpacing ?? 1.15 })}
                            >
                              {editorState.lineSpacingMode === null ? <option value="" disabled /> : null}
                              <option value="multiple">{i18n.t("notepad.ribbon.paragraph.lineSpacing.multiple")}</option>
                              <option value="exact">{i18n.t("notepad.ribbon.paragraph.lineSpacing.exact")}</option>
                            </HTMLSelect>
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.lineSpacing")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable || editorState.lineSpacingMode === "exact"}
                              min={1}
                              max={3}
                              step={0.05}
                              value={editorState.lineSpacing}
                              mixed={editorState.lineSpacingValueMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ lineSpacing: value })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.exactLineSpacing")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable || editorState.lineSpacingMode !== "exact"}
                              min={8}
                              max={96}
                              step={0.5}
                              value={editorState.exactLineSpacingPt}
                              mixed={editorState.lineSpacingValueMixed}
                              defaultLabel="18 pt"
                              suffix=" pt"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({
                                lineSpacingMode: "exact", exactLineSpacingPt: value ?? 18
                              })}
                            />
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.direction")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.paragraphDirection ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateParagraphFormat({
                                paragraphDirection: event.currentTarget.value === "ltr" || event.currentTarget.value === "rtl"
                                  ? event.currentTarget.value
                                  : null
                              })}
                            >
                              <option value="">{i18n.t("notepad.ribbon.paragraph.direction.default")}</option>
                              <option value="ltr">{i18n.t("notepad.ribbon.paragraph.direction.ltr")}</option>
                              <option value="rtl">{i18n.t("notepad.ribbon.paragraph.direction.rtl")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.lastLineAlignment")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.lastLineAlignment ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateParagraphFormat({
                                lastLineAlignment: event.currentTarget.value
                                  ? event.currentTarget.value as "auto" | "left" | "center" | "right" | "justify"
                                  : null
                              })}
                            >
                              <option value="">{i18n.t("notepad.ribbon.paragraph.lastLine.default")}</option>
                              <option value="auto">{i18n.t("notepad.ribbon.paragraph.lastLine.auto")}</option>
                              <option value="left">{i18n.t("notepad.ribbon.paragraph.lastLine.left")}</option>
                              <option value="center">{i18n.t("notepad.ribbon.paragraph.lastLine.center")}</option>
                              <option value="right">{i18n.t("notepad.ribbon.paragraph.lastLine.right")}</option>
                              <option value="justify">{i18n.t("notepad.ribbon.paragraph.lastLine.justify")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.justificationMode")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={editorState.justificationMode ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateParagraphFormat({
                                justificationMode: event.currentTarget.value
                                  ? event.currentTarget.value as "auto" | "interWord" | "interCharacter"
                                  : null
                              })}
                            >
                              <option value="">{i18n.t("notepad.ribbon.paragraph.justification.default")}</option>
                              <option value="auto">{i18n.t("notepad.ribbon.paragraph.justification.auto")}</option>
                              <option value="interWord">{i18n.t("notepad.ribbon.paragraph.justification.interWord")}</option>
                              <option value="interCharacter">{i18n.t("notepad.ribbon.paragraph.justification.interCharacter")}</option>
                            </HTMLSelect>
                            <Button
                              active={editorState.compactSpacing === true}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              text={i18n.t("notepad.ribbon.paragraph.compactSpacing")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={() => updateParagraphFormat({ compactSpacing: editorState.compactSpacing !== true })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.spaceBefore")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              min={0}
                              max={144}
                              step={0.5}
                              value={editorState.spaceBeforePt}
                              mixed={editorState.spaceBeforePtMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" pt"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ spaceBeforePt: value })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.spaceAfter")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              min={0}
                              max={144}
                              step={0.5}
                              value={editorState.spaceAfterPt}
                              mixed={editorState.spaceAfterPtMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" pt"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ spaceAfterPt: value })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.firstLineIndent")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              min={-50}
                              max={100}
                              step={0.1}
                              value={editorState.firstLineIndentMm}
                              mixed={editorState.firstLineIndentMmMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" mm"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ firstLineIndentMm: value })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.leftIndent")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              min={0}
                              max={100}
                              step={0.1}
                              value={editorState.leftIndentMm}
                              mixed={editorState.leftIndentMmMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" mm"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ leftIndentMm: value })}
                            />
                            <ParagraphFormatNumberInput
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.rightIndent")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              min={0}
                              max={100}
                              step={0.1}
                              value={editorState.rightIndentMm}
                              mixed={editorState.rightIndentMmMixed}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" mm"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ rightIndentMm: value })}
                            />
                            <ParagraphFormatSelect
                              ariaLabel={i18n.t("notepad.ribbon.paragraph.tabInterval")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              value={editorState.tabIntervalMm}
                              mixed={editorState.tabIntervalMmMixed}
                              values={[5, 10, 12.5, 15, 20, 25, 30, 40]}
                              defaultLabel={i18n.t("notepad.ribbon.paragraph.default")}
                              suffix=" mm"
                              onRememberSelection={rememberTextFormatSelection}
                              onChange={(value) => updateParagraphFormat({ tabIntervalMm: value })}
                            />
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.tabStopAlignment")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={tabStopAlignment}
                              onChange={(event) => setTabStopAlignment(event.currentTarget.value as NotepadTabStopAlignment)}
                            >
                              <option value="left">{i18n.t("notepad.ribbon.paragraph.tabStopAlignment.left")}</option>
                              <option value="center">{i18n.t("notepad.ribbon.paragraph.tabStopAlignment.center")}</option>
                              <option value="right">{i18n.t("notepad.ribbon.paragraph.tabStopAlignment.right")}</option>
                              <option value="decimal">{i18n.t("notepad.ribbon.paragraph.tabStopAlignment.decimal")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.paragraph.tabStopLeader")}
                              disabled={readOnly || !editorState.paragraphFormatAvailable}
                              minimal
                              value={tabStopLeader}
                              onChange={(event) => setTabStopLeader(event.currentTarget.value as NotepadTabStopLeader)}
                            >
                              <option value="none">{i18n.t("notepad.ribbon.paragraph.tabStopLeader.none")}</option>
                              <option value="dots">{i18n.t("notepad.ribbon.paragraph.tabStopLeader.dots")}</option>
                              <option value="dashes">{i18n.t("notepad.ribbon.paragraph.tabStopLeader.dashes")}</option>
                              <option value="line">{i18n.t("notepad.ribbon.paragraph.tabStopLeader.line")}</option>
                            </HTMLSelect>
                            <Button
                              minimal
                              disabled={readOnly || !editorState.tabInsertionAvailable}
                              icon="arrow-right"
                              text={i18n.t("notepad.ribbon.paragraph.insertTab")}
                              onClick={() => editor.chain().focus().insertNotepadTab().run()}
                            />
                            <Button
                              minimal
                              disabled={readOnly || !editorState.hasParagraphFormat}
                              icon="reset"
                              aria-label={i18n.t("notepad.ribbon.paragraph.clear")}
                              onClick={() => editor.chain().focus().clearNotepadParagraphFormat().run()}
                            />
                          </div>
                          <Button
                            className="notepad-paragraph-dialog-launcher"
                            disabled={readOnly || !editorState.paragraphFormatAvailable}
                            minimal
                            small
                            text="↘"
                            aria-label={i18n.t("notepad.paragraphDialog.open")}
                            title={i18n.t("notepad.paragraphDialog.open")}
                            onMouseDown={rememberTextFormatSelection}
                            onClick={openParagraphDialog}
                          />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--arrange" label={i18n.t("notepad.ribbon.layout.arrange")}>
                          <ButtonGroup minimal>
                            <Button disabled text={i18n.t("notepad.ribbon.layout.position")} />
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.layout.wrapText")}
                              disabled={readOnly || !editorState.image}
                              minimal
                              value={editorState.imageWrapStyle}
                              onChange={(event) => updateSelectedImage({
                                wrapStyle: event.currentTarget.value as NotepadImageWrapStyle
                              })}
                            >
                              <option value="inline">{i18n.t("notepad.image.wrap.inline")}</option>
                              <option value="square">{i18n.t("notepad.image.wrap.square")}</option>
                              <option value="topBottom">{i18n.t("notepad.image.wrap.topBottom")}</option>
                            </HTMLSelect>
                            {(["left", "center", "right"] as const).map((alignment) => (
                              <Button
                                active={editorState.imageAlignment === alignment}
                                disabled={readOnly || !editorState.image}
                                key={alignment}
                                text={i18n.t(`notepad.image.align.${alignment}` as MessageKey)}
                                onClick={() => updateSelectedImage({ alignment })}
                              />
                            ))}
                            <HTMLSelect
                              aria-label={i18n.t("notepad.image.width")}
                              disabled={readOnly || !editorState.image}
                              minimal
                              value={String(editorState.imageWidthMm)}
                              onChange={(event) => updateSelectedImage({
                                widthMm: Number(event.currentTarget.value)
                              })}
                            >
                              {![40, 60, 80, 100, 120, 140].includes(editorState.imageWidthMm) ? (
                                <option value={editorState.imageWidthMm}>{editorState.imageWidthMm} mm</option>
                              ) : null}
                              {[40, 60, 80, 100, 120, 140].map((width) => <option key={width} value={width}>{width} mm</option>)}
                            </HTMLSelect>
                            <Button disabled text={i18n.t("notepad.ribbon.layout.bringForward")} />
                            <Button disabled text={i18n.t("notepad.ribbon.layout.sendBackward")} />
                            <Button
                              disabled={readOnly || !editorState.image}
                              icon="trash"
                              text={i18n.t("notepad.image.delete")}
                              onClick={() => editor.chain().focus().deleteSelection().run()}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                      </>
                    ) : null}
      
    </>
  );
}
