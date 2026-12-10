import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import {
  type NotepadFontFamily,
  type NotepadBaselinePosition,
  type NotepadCharacterCase,
  type NotepadTextLanguage,
  type NotepadTextEmphasisStyle,
  type NotepadTextEmphasisPosition,
  type NotepadFontKerningMode,
  type NotepadFontLigatureMode,
  type NotepadNumericSpacingMode,
  type NotepadNumericFigureMode,
  type NotepadNumericFractionMode,
  type NotepadUnderlineStyle,
  type NotepadStrikeStyle,
  type NotepadParagraphBorderStyle
} from "#shared/notepad";

import type { NotepadEditorController } from "./useNotepadEditorComposition";

type NotepadParagraphAlignment = "left" | "center" | "right" | "justify";
type NotepadSpecialIndent = "none" | "firstLine" | "hanging";

export function NotepadEditorFormattingDialogs({ controller }: { controller: NotepadEditorController }) {
  const {
    i18n,
    editorState,
    advancedFontOpen,
    fontDialogTab,
    setFontDialogTab,
    fontDialogDraft,
    fontDialogError,
    paragraphDecorationDialogOpen,
    paragraphDecorationDialogTab,
    setParagraphDecorationDialogTab,
    paragraphDecorationDialogDraft,
    paragraphDialogOpen,
    paragraphDialogTab,
    setParagraphDialogTab,
    paragraphDialogDraft,
    setParagraphDialogDraft,
    paragraphDialogError,
    tabStopDialogOpen,
    tabStopDialogDraft,
    setTabStopDialogDraft,
    tabStopDialogError,
    setTabStopDialogError,
    linkDialogOpen,
    linkText,
    setLinkText,
    linkUrl,
    setLinkUrl,
    linkTitle,
    setLinkTitle,
    linkTargetBlank,
    setLinkTargetBlank,
    linkError,
    setLinkError,
    textFormatSelectionRef,
    closeAdvancedFontDialog,
    updateFontDialogDraft,
    applyFontDialog,
    closeParagraphDecorationDialog,
    updateParagraphDecorationDialogDraft,
    selectParagraphBorderSetting,
    applyParagraphDecorationDialog,
    closeParagraphDialog,
    updateParagraphDialogDraft,
    markParagraphDialogFieldsDirty,
    applyParagraphDialog,
    openTabStopDialog,
    closeTabStopDialog,
    selectTabStop,
    setTabStop,
    clearSelectedTabStop,
    applyTabStopDialog,
    closeLinkDialog,
    applyLink,
    removeLink,
    FontDialogSelect,
    ParagraphDialogMetricField
  } = controller;

  return (
    <>
<Dialog
              className="notepad-paragraph-decoration-dialog"
              isOpen={paragraphDecorationDialogOpen}
              title={i18n.t("notepad.paragraphDecoration.dialogTitle")}
              onClose={closeParagraphDecorationDialog}
            >
              <DialogBody>
                <div className="notepad-paragraph-decoration-dialog-tabs" role="tablist" aria-label={i18n.t("notepad.paragraphDecoration.dialogTitle")}>
                  <Button
                    active={paragraphDecorationDialogTab === "borders"}
                    aria-selected={paragraphDecorationDialogTab === "borders"}
                    role="tab"
                    text={i18n.t("notepad.paragraphDecoration.borders")}
                    onClick={() => setParagraphDecorationDialogTab("borders")}
                  />
                  <Button
                    active={paragraphDecorationDialogTab === "shading"}
                    aria-selected={paragraphDecorationDialogTab === "shading"}
                    role="tab"
                    text={i18n.t("notepad.paragraphDecoration.shading")}
                    onClick={() => setParagraphDecorationDialogTab("shading")}
                  />
                </div>
      
                {paragraphDecorationDialogTab === "borders" ? (
                  <div className="notepad-paragraph-decoration-dialog-content">
                    <fieldset className="notepad-paragraph-decoration-setting">
                      <legend>{i18n.t("notepad.paragraphDecoration.setting")}</legend>
                      <Button
                        active={!paragraphDecorationDialogDraft.paragraphBorderStyle}
                        icon="disable"
                        text={i18n.t("notepad.paragraphDecoration.none")}
                        onClick={() => selectParagraphBorderSetting("none")}
                      />
                      <Button
                        active={Boolean(paragraphDecorationDialogDraft.paragraphBorderStyle)}
                        icon="widget"
                        text={i18n.t("notepad.paragraphDecoration.box")}
                        onClick={() => selectParagraphBorderSetting("box")}
                      />
                    </fieldset>
                    <div className="notepad-paragraph-decoration-dialog-grid">
                      <label className="notepad-paragraph-decoration-dialog-field">
                        <span>{i18n.t("notepad.paragraphDecoration.borderStyle")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.paragraphDecoration.borderStyle")}
                          disabled={!paragraphDecorationDialogDraft.paragraphBorderStyle}
                          fill
                          value={paragraphDecorationDialogDraft.paragraphBorderStyle ?? ""}
                          onChange={(event) => updateParagraphDecorationDialogDraft(
                            "paragraphBorderStyle",
                            (event.currentTarget.value || null) as NotepadParagraphBorderStyle | null
                          )}
                        >
                          <option value="solid">{i18n.t("notepad.paragraphDecoration.solid")}</option>
                          <option value="double">{i18n.t("notepad.paragraphDecoration.double")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-paragraph-decoration-dialog-field">
                        <span>{i18n.t("notepad.paragraphDecoration.borderColor")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.paragraphDecoration.borderColor")}
                          disabled={!paragraphDecorationDialogDraft.paragraphBorderStyle}
                          fill
                          value={paragraphDecorationDialogDraft.paragraphBorderColor ?? ""}
                          onChange={(event) => updateParagraphDecorationDialogDraft("paragraphBorderColor", event.currentTarget.value || null)}
                        >
                          <option value="#293542">{i18n.t("notepad.paragraphDecoration.dark")}</option>
                          <option value="#137cbd">{i18n.t("notepad.paragraphDecoration.blue")}</option>
                          <option value="#d9822b">{i18n.t("notepad.paragraphDecoration.orange")}</option>
                          <option value="#db3737">{i18n.t("notepad.paragraphDecoration.red")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-paragraph-decoration-dialog-field">
                        <span>{i18n.t("notepad.paragraphDecoration.borderWidth")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.paragraphDecoration.borderWidth")}
                          disabled={!paragraphDecorationDialogDraft.paragraphBorderStyle}
                          fill
                          value={String(paragraphDecorationDialogDraft.paragraphBorderWidthPt ?? "")}
                          onChange={(event) => updateParagraphDecorationDialogDraft("paragraphBorderWidthPt", Number(event.currentTarget.value))}
                        >
                          {[0.5, 1, 1.5, 2, 3].map((width) => <option key={width} value={width}>{width} pt</option>)}
                        </HTMLSelect>
                      </label>
                      <label className="notepad-paragraph-decoration-dialog-field">
                        <span>{i18n.t("notepad.paragraphDecoration.padding")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.paragraphDecoration.padding")}
                          disabled={!paragraphDecorationDialogDraft.paragraphBorderStyle}
                          fill
                          value={String(paragraphDecorationDialogDraft.paragraphPaddingPt ?? "")}
                          onChange={(event) => updateParagraphDecorationDialogDraft("paragraphPaddingPt", Number(event.currentTarget.value))}
                        >
                          {[0, 4, 8, 12].map((padding) => <option key={padding} value={padding}>{padding} pt</option>)}
                        </HTMLSelect>
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="notepad-paragraph-decoration-dialog-field notepad-paragraph-decoration-shading-field">
                    <span>{i18n.t("notepad.paragraphDecoration.background")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.paragraphDecoration.background")}
                      fill
                      value={paragraphDecorationDialogDraft.paragraphBackgroundColor ?? ""}
                      onChange={(event) => updateParagraphDecorationDialogDraft("paragraphBackgroundColor", event.currentTarget.value || null)}
                    >
                      <option value="">{i18n.t("notepad.paragraphDecoration.none")}</option>
                      <option value="#d9ecff">{i18n.t("notepad.paragraphDecoration.blue")}</option>
                      <option value="#e7f5e7">{i18n.t("notepad.paragraphDecoration.green")}</option>
                      <option value="#fff3cd">{i18n.t("notepad.paragraphDecoration.yellow")}</option>
                      <option value="#fde2e2">{i18n.t("notepad.paragraphDecoration.red")}</option>
                    </HTMLSelect>
                  </label>
                )}
      
                <fieldset className="notepad-paragraph-decoration-preview">
                  <legend>{i18n.t("notepad.paragraphDecoration.preview")}</legend>
                  <div style={{
                    backgroundColor: paragraphDecorationDialogDraft.paragraphBackgroundColor ?? undefined,
                    borderColor: paragraphDecorationDialogDraft.paragraphBorderColor ?? undefined,
                    borderStyle: paragraphDecorationDialogDraft.paragraphBorderStyle ?? undefined,
                    borderWidth: paragraphDecorationDialogDraft.paragraphBorderWidthPt === null ? undefined : `${paragraphDecorationDialogDraft.paragraphBorderWidthPt}pt`,
                    padding: `${paragraphDecorationDialogDraft.paragraphPaddingPt ?? 4}pt`
                  }}>
                    {i18n.t("notepad.paragraphDecoration.previewText")}
                  </div>
                </fieldset>
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.paragraphDecoration.cancel")} onClick={closeParagraphDecorationDialog} />
                  <Button intent="primary" text={i18n.t("notepad.paragraphDecoration.apply")} onClick={applyParagraphDecorationDialog} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-font-dialog"
              isOpen={advancedFontOpen}
              title={i18n.t("notepad.fontDialog.title")}
              onClose={closeAdvancedFontDialog}
            >
              <DialogBody>
                <div className="notepad-font-dialog-tabs" role="tablist" aria-label={i18n.t("notepad.fontDialog.title")}>
                  <Button
                    active={fontDialogTab === "font"}
                    aria-selected={fontDialogTab === "font"}
                    role="tab"
                    text={i18n.t("notepad.fontDialog.font")}
                    onClick={() => setFontDialogTab("font")}
                  />
                  <Button
                    active={fontDialogTab === "advanced"}
                    aria-selected={fontDialogTab === "advanced"}
                    role="tab"
                    text={i18n.t("notepad.fontDialog.advanced")}
                    onClick={() => setFontDialogTab("advanced")}
                  />
                </div>
      
                {fontDialogTab === "font" ? (
                  <>
                    <div className="notepad-font-dialog-grid">
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.family")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.ribbon.font.family")}
                          fill
                          value={fontDialogDraft.fontFamily ?? ""}
                          onChange={(event) => updateFontDialogDraft(
                            "fontFamily",
                            event.currentTarget.value ? event.currentTarget.value as NotepadFontFamily : null
                          )}
                        >
                          <option value="">{editorState.fontFamilyMixed ? "" : i18n.t("notepad.ribbon.font.default")}</option>
                          <option value="microsoftYaHei">Microsoft YaHei</option>
                          <option value="simsun">SimSun</option>
                          <option value="ibmPlexSans">IBM Plex Sans</option>
                          <option value="arial">Arial</option>
                          <option value="timesNewRoman">Times New Roman</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.size")}</span>
                        <InputGroup
                          aria-label={i18n.t("notepad.ribbon.font.size")}
                          inputMode="decimal"
                          max={96}
                          min={6}
                          step={0.5}
                          type="number"
                          value={fontDialogDraft.fontSizePt}
                          onChange={(event) => updateFontDialogDraft("fontSizePt", event.currentTarget.value)}
                        />
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.color")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.ribbon.font.color")}
                          fill
                          value={fontDialogDraft.color ?? ""}
                          onChange={(event) => updateFontDialogDraft("color", event.currentTarget.value || null)}
                        >
                          <option value="">{editorState.textColorMixed ? "" : i18n.t("notepad.ribbon.font.automaticColor")}</option>
                          <option value="#20252b">{i18n.t("notepad.ribbon.font.color.black")}</option>
                          <option value="#1f5f99">{i18n.t("notepad.ribbon.font.color.blue")}</option>
                          <option value="#c23030">{i18n.t("notepad.ribbon.font.color.red")}</option>
                          <option value="#287a45">{i18n.t("notepad.ribbon.font.color.green")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.language")}</span>
                        <HTMLSelect
                          aria-label={i18n.t("notepad.ribbon.font.language")}
                          fill
                          value={fontDialogDraft.language ?? ""}
                          onChange={(event) => updateFontDialogDraft(
                            "language",
                            event.currentTarget.value ? event.currentTarget.value as NotepadTextLanguage : null
                          )}
                        >
                          <option value="">{editorState.mixedTextStyleAttributes.includes("language") ? "" : i18n.t("notepad.ribbon.font.language.auto")}</option>
                          <option value="zh-CN">{i18n.t("notepad.ribbon.font.language.zhCN")}</option>
                          <option value="zh-HK">{i18n.t("notepad.ribbon.font.language.zhHK")}</option>
                          <option value="en-US">{i18n.t("notepad.ribbon.font.language.enUS")}</option>
                          <option value="ja-JP">{i18n.t("notepad.ribbon.font.language.jaJP")}</option>
                          <option value="de-DE">{i18n.t("notepad.ribbon.font.language.deDE")}</option>
                        </HTMLSelect>
                      </label>
                    </div>
      
                    <fieldset className="notepad-font-dialog-section">
                      <legend>{i18n.t("notepad.fontDialog.effects")}</legend>
                      <div className="notepad-font-dialog-effects">
                        <Checkbox
                          checked={fontDialogDraft.bold === true}
                          indeterminate={fontDialogDraft.bold === null}
                          label={i18n.t("notepad.command.bold")}
                          onChange={(event) => updateFontDialogDraft("bold", event.currentTarget.checked)}
                        />
                        <Checkbox
                          checked={fontDialogDraft.italic === true}
                          indeterminate={fontDialogDraft.italic === null}
                          label={i18n.t("notepad.command.italic")}
                          onChange={(event) => updateFontDialogDraft("italic", event.currentTarget.checked)}
                        />
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.underlineStyle")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.underlineStyle")}
                            fill
                            value={fontDialogDraft.underlineStyle ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "underlineStyle",
                              event.currentTarget.value ? event.currentTarget.value as NotepadUnderlineStyle : null
                            )}
                          >
                            <option value="">{editorState.underlineStyleMixed ? "" : i18n.t("notepad.ribbon.font.underline.none")}</option>
                            <option value="single">{i18n.t("notepad.ribbon.font.underline.single")}</option>
                            <option value="double">{i18n.t("notepad.ribbon.font.underline.double")}</option>
                            <option value="dotted">{i18n.t("notepad.ribbon.font.underline.dotted")}</option>
                            <option value="dashed">{i18n.t("notepad.ribbon.font.underline.dashed")}</option>
                            <option value="wavy">{i18n.t("notepad.ribbon.font.underline.wavy")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.underlineColor")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.underlineColor")}
                            disabled={!fontDialogDraft.underlineStyle}
                            fill
                            value={fontDialogDraft.underlineColor ?? ""}
                            onChange={(event) => updateFontDialogDraft("underlineColor", event.currentTarget.value || null)}
                          >
                            <option value="">{editorState.underlineColorMixed ? "" : i18n.t("notepad.ribbon.font.underline.currentColor")}</option>
                            <option value="#20252b">{i18n.t("notepad.ribbon.font.color.black")}</option>
                            <option value="#1f5f99">{i18n.t("notepad.ribbon.font.color.blue")}</option>
                            <option value="#c23030">{i18n.t("notepad.ribbon.font.color.red")}</option>
                            <option value="#287a45">{i18n.t("notepad.ribbon.font.color.green")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.strikeStyle")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.strikeStyle")}
                            fill
                            value={fontDialogDraft.strikeStyle ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "strikeStyle",
                              event.currentTarget.value ? event.currentTarget.value as NotepadStrikeStyle : null
                            )}
                          >
                            <option value="">{editorState.strikeStyleMixed ? "" : i18n.t("notepad.ribbon.font.strike.none")}</option>
                            <option value="single">{i18n.t("notepad.ribbon.font.strike.single")}</option>
                            <option value="double">{i18n.t("notepad.ribbon.font.strike.double")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.strikeColor")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.strikeColor")}
                            disabled={!fontDialogDraft.strikeStyle}
                            fill
                            value={fontDialogDraft.strikeColor ?? ""}
                            onChange={(event) => updateFontDialogDraft("strikeColor", event.currentTarget.value || null)}
                          >
                            <option value="">{editorState.strikeColorMixed ? "" : i18n.t("notepad.ribbon.font.strike.currentColor")}</option>
                            <option value="#20252b">{i18n.t("notepad.ribbon.font.color.black")}</option>
                            <option value="#1f5f99">{i18n.t("notepad.ribbon.font.color.blue")}</option>
                            <option value="#c23030">{i18n.t("notepad.ribbon.font.color.red")}</option>
                            <option value="#287a45">{i18n.t("notepad.ribbon.font.color.green")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.baseline")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.baseline")}
                            fill
                            value={fontDialogDraft.baselinePosition ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "baselinePosition",
                              event.currentTarget.value ? event.currentTarget.value as NotepadBaselinePosition : null
                            )}
                          >
                            <option value="">{editorState.mixedTextStyleAttributes.includes("baselinePosition") ? "" : i18n.t("notepad.ribbon.font.baseline.normal")}</option>
                            <option value="superscript">{i18n.t("notepad.ribbon.font.superscript")}</option>
                            <option value="subscript">{i18n.t("notepad.ribbon.font.subscript")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.characterCase")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.characterCase")}
                            fill
                            value={fontDialogDraft.characterCase ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "characterCase",
                              event.currentTarget.value ? event.currentTarget.value as NotepadCharacterCase : null
                            )}
                          >
                            <option value="">{editorState.mixedTextStyleAttributes.includes("characterCase") ? "" : i18n.t("notepad.ribbon.font.case.normal")}</option>
                            <option value="uppercase">{i18n.t("notepad.ribbon.font.case.uppercase")}</option>
                            <option value="smallCaps">{i18n.t("notepad.ribbon.font.case.smallCaps")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.emphasisStyle")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.emphasisStyle")}
                            fill
                            value={fontDialogDraft.emphasisStyle ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "emphasisStyle",
                              event.currentTarget.value ? event.currentTarget.value as NotepadTextEmphasisStyle : null
                            )}
                          >
                            <option value="">{editorState.mixedTextStyleAttributes.includes("emphasisStyle") ? "" : i18n.t("notepad.ribbon.font.emphasis.none")}</option>
                            <option value="dot">{i18n.t("notepad.ribbon.font.emphasis.dot")}</option>
                            <option value="circle">{i18n.t("notepad.ribbon.font.emphasis.circle")}</option>
                            <option value="sesame">{i18n.t("notepad.ribbon.font.emphasis.sesame")}</option>
                          </HTMLSelect>
                        </label>
                        <label className="notepad-font-dialog-field">
                          <span>{i18n.t("notepad.ribbon.font.emphasisPosition")}</span>
                          <HTMLSelect
                            aria-label={i18n.t("notepad.ribbon.font.emphasisPosition")}
                            disabled={!fontDialogDraft.emphasisStyle}
                            fill
                            value={fontDialogDraft.emphasisPosition ?? ""}
                            onChange={(event) => updateFontDialogDraft(
                              "emphasisPosition",
                              event.currentTarget.value as NotepadTextEmphasisPosition
                            )}
                          >
                            {editorState.mixedTextStyleAttributes.includes("emphasisPosition") ? <option value="" disabled /> : null}
                            <option value="over">{i18n.t("notepad.ribbon.font.emphasis.over")}</option>
                            <option value="under">{i18n.t("notepad.ribbon.font.emphasis.under")}</option>
                          </HTMLSelect>
                        </label>
                      </div>
                    </fieldset>
                  </>
                ) : (
                  <fieldset className="notepad-font-dialog-section">
                    <legend>{i18n.t("notepad.fontDialog.advanced")}</legend>
                    <div className="notepad-font-dialog-grid is-three-column">
                      <FontDialogSelect
                        label={i18n.t("notepad.ribbon.font.characterSpacing")}
                        value={fontDialogDraft.letterSpacingPt}
                        mixed={editorState.mixedTextStyleAttributes.includes("letterSpacingPt")}
                        options={[-1, -0.5, 0, 0.5, 1, 2, 3]}
                        suffix=" pt"
                        onChange={(value) => updateFontDialogDraft("letterSpacingPt", value)}
                      />
                      <FontDialogSelect
                        label={i18n.t("notepad.ribbon.font.horizontalScale")}
                        value={fontDialogDraft.horizontalScalePercent}
                        mixed={editorState.mixedTextStyleAttributes.includes("horizontalScalePercent")}
                        options={[80, 90, 100, 110, 120, 150]}
                        suffix="%"
                        onChange={(value) => updateFontDialogDraft("horizontalScalePercent", value)}
                      />
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.kerning")}</span>
                        <HTMLSelect aria-label={i18n.t("notepad.ribbon.font.kerning")} fill value={fontDialogDraft.fontKerning ?? ""} onChange={(event) => updateFontDialogDraft("fontKerning", event.currentTarget.value ? event.currentTarget.value as NotepadFontKerningMode : null)}>
                          <option value="">{editorState.mixedTextStyleAttributes.includes("fontKerning") ? "" : i18n.t("notepad.ribbon.font.kerning.default")}</option>
                          <option value="auto">{i18n.t("notepad.ribbon.font.kerning.auto")}</option>
                          <option value="normal">{i18n.t("notepad.ribbon.font.kerning.normal")}</option>
                          <option value="none">{i18n.t("notepad.ribbon.font.kerning.none")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.ligatures")}</span>
                        <HTMLSelect aria-label={i18n.t("notepad.ribbon.font.ligatures")} fill value={fontDialogDraft.fontLigatures ?? ""} onChange={(event) => updateFontDialogDraft("fontLigatures", event.currentTarget.value ? event.currentTarget.value as NotepadFontLigatureMode : null)}>
                          <option value="">{editorState.mixedTextStyleAttributes.includes("fontLigatures") ? "" : i18n.t("notepad.ribbon.font.ligatures.default")}</option>
                          <option value="common">{i18n.t("notepad.ribbon.font.ligatures.common")}</option>
                          <option value="none">{i18n.t("notepad.ribbon.font.ligatures.none")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.numericSpacing")}</span>
                        <HTMLSelect aria-label={i18n.t("notepad.ribbon.font.numericSpacing")} fill value={fontDialogDraft.numericSpacing ?? ""} onChange={(event) => updateFontDialogDraft("numericSpacing", event.currentTarget.value ? event.currentTarget.value as NotepadNumericSpacingMode : null)}>
                          <option value="">{editorState.mixedTextStyleAttributes.includes("numericSpacing") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultSpacing")}</option>
                          <option value="proportional">{i18n.t("notepad.ribbon.font.numeric.proportional")}</option>
                          <option value="tabular">{i18n.t("notepad.ribbon.font.numeric.tabular")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.numericFigure")}</span>
                        <HTMLSelect aria-label={i18n.t("notepad.ribbon.font.numericFigure")} fill value={fontDialogDraft.numericFigure ?? ""} onChange={(event) => updateFontDialogDraft("numericFigure", event.currentTarget.value ? event.currentTarget.value as NotepadNumericFigureMode : null)}>
                          <option value="">{editorState.mixedTextStyleAttributes.includes("numericFigure") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultFigure")}</option>
                          <option value="lining">{i18n.t("notepad.ribbon.font.numeric.lining")}</option>
                          <option value="oldstyle">{i18n.t("notepad.ribbon.font.numeric.oldstyle")}</option>
                        </HTMLSelect>
                      </label>
                      <label className="notepad-font-dialog-field">
                        <span>{i18n.t("notepad.ribbon.font.numericFraction")}</span>
                        <HTMLSelect aria-label={i18n.t("notepad.ribbon.font.numericFraction")} fill value={fontDialogDraft.numericFraction ?? ""} onChange={(event) => updateFontDialogDraft("numericFraction", event.currentTarget.value ? event.currentTarget.value as NotepadNumericFractionMode : null)}>
                          <option value="">{editorState.mixedTextStyleAttributes.includes("numericFraction") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultFraction")}</option>
                          <option value="diagonal">{i18n.t("notepad.ribbon.font.numeric.diagonal")}</option>
                          <option value="stacked">{i18n.t("notepad.ribbon.font.numeric.stacked")}</option>
                        </HTMLSelect>
                      </label>
                      <Checkbox
                        checked={fontDialogDraft.slashedZero === true}
                        indeterminate={fontDialogDraft.slashedZero === null}
                        label={i18n.t("notepad.ribbon.font.numeric.slashedZero")}
                        onChange={(event) => updateFontDialogDraft("slashedZero", event.currentTarget.checked)}
                      />
                    </div>
                  </fieldset>
                )}
      
                <fieldset className="notepad-font-dialog-preview">
                  <legend>{i18n.t("notepad.fontDialog.preview")}</legend>
                  <span style={{
                    color: fontDialogDraft.color ?? undefined,
                    fontSize: fontDialogDraft.fontSizePt ? `${fontDialogDraft.fontSizePt}pt` : undefined,
                    fontStyle: fontDialogDraft.italic ? "italic" : undefined,
                    fontWeight: fontDialogDraft.bold ? 700 : undefined,
                    letterSpacing: fontDialogDraft.letterSpacingPt === null ? undefined : `${fontDialogDraft.letterSpacingPt}pt`,
                    textDecorationLine: [fontDialogDraft.underlineStyle ? "underline" : "", fontDialogDraft.strikeStyle ? "line-through" : ""].filter(Boolean).join(" ") || undefined,
                    textTransform: fontDialogDraft.characterCase === "uppercase" ? "uppercase" : undefined,
                    fontVariant: fontDialogDraft.characterCase === "smallCaps" ? "small-caps" : undefined
                  }}>
                    AaBbCc 你好 123
                  </span>
                </fieldset>
                {fontDialogError ? <Callout intent="danger">{fontDialogError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.fontDialog.cancel")} onClick={closeAdvancedFontDialog} />
                  <Button intent="primary" text={i18n.t("notepad.fontDialog.apply")} onClick={applyFontDialog} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-paragraph-dialog"
              isOpen={paragraphDialogOpen}
              title={i18n.t("notepad.paragraphDialog.title")}
              onClose={closeParagraphDialog}
            >
              <DialogBody>
                <div className="notepad-paragraph-dialog-tabs" role="tablist" aria-label={i18n.t("notepad.paragraphDialog.title")}>
                  <Button
                    active={paragraphDialogTab === "indentsSpacing"}
                    aria-selected={paragraphDialogTab === "indentsSpacing"}
                    role="tab"
                    text={i18n.t("notepad.paragraphDialog.indentsSpacing")}
                    onClick={() => setParagraphDialogTab("indentsSpacing")}
                  />
                  <Button
                    active={paragraphDialogTab === "linePageBreaks"}
                    aria-selected={paragraphDialogTab === "linePageBreaks"}
                    role="tab"
                    text={i18n.t("notepad.paragraphDialog.linePageBreaks")}
                    onClick={() => setParagraphDialogTab("linePageBreaks")}
                  />
                </div>
      
                {paragraphDialogTab === "indentsSpacing" ? (
                  <>
                <div className="notepad-paragraph-dialog-grid">
                  <label className="notepad-paragraph-dialog-field">
                    <span>{i18n.t("notepad.paragraphDialog.alignment")}</span>
                    <HTMLSelect
                      aria-label={i18n.t("notepad.paragraphDialog.alignment")}
                      fill
                       value={paragraphDialogDraft.alignment}
                       onChange={(event) => {
                         const alignment = event.currentTarget.value as NotepadParagraphAlignment;
                         updateParagraphDialogDraft("alignment", alignment);
                       }}
                     >
                       {paragraphDialogDraft.alignment === "" ? <option value="" disabled /> : null}
                      <option value="left">{i18n.t("notepad.command.alignLeft")}</option>
                      <option value="center">{i18n.t("notepad.command.alignCenter")}</option>
                      <option value="right">{i18n.t("notepad.command.alignRight")}</option>
                      <option value="justify">{i18n.t("notepad.ribbon.paragraph.justify")}</option>
                    </HTMLSelect>
                  </label>
                </div>
      
                <fieldset className="notepad-paragraph-dialog-section">
                  <legend>{i18n.t("notepad.paragraphDialog.indentation")}</legend>
                  <div className="notepad-paragraph-dialog-grid is-two-column">
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.ribbon.paragraph.leftIndent")}
                      label={i18n.t("notepad.paragraphDialog.left")}
                      max={100}
                      min={0}
                      step={0.1}
                      suffix="mm"
                      value={paragraphDialogDraft.leftIndentMm}
                      onChange={(value) => updateParagraphDialogDraft("leftIndentMm", value)}
                    />
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.ribbon.paragraph.rightIndent")}
                      label={i18n.t("notepad.paragraphDialog.right")}
                      max={100}
                      min={0}
                      step={0.1}
                      suffix="mm"
                      value={paragraphDialogDraft.rightIndentMm}
                      onChange={(value) => updateParagraphDialogDraft("rightIndentMm", value)}
                    />
                    <label className="notepad-paragraph-dialog-field">
                      <span>{i18n.t("notepad.paragraphDialog.special")}</span>
                      <HTMLSelect
                        aria-label={i18n.t("notepad.paragraphDialog.special")}
                        fill
                        value={paragraphDialogDraft.specialIndent}
                        onChange={(event) => {
                          const specialIndent = event.currentTarget.value as NotepadSpecialIndent;
                         setParagraphDialogDraft((draft) => ({
                           ...draft,
                           specialIndent,
                           specialIndentMm: specialIndent === "none" ? "" : draft.specialIndentMm || "0"
                         }));
                         markParagraphDialogFieldsDirty(["specialIndent", "specialIndentMm"]);
                       }}
                     >
                       {paragraphDialogDraft.specialIndent === "" ? <option value="" disabled /> : null}
                        <option value="none">{i18n.t("notepad.paragraphDialog.special.none")}</option>
                        <option value="firstLine">{i18n.t("notepad.paragraphDialog.special.firstLine")}</option>
                        <option value="hanging">{i18n.t("notepad.paragraphDialog.special.hanging")}</option>
                      </HTMLSelect>
                    </label>
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.paragraphDialog.by")}
                      disabled={paragraphDialogDraft.specialIndent === "none"}
                      label={i18n.t("notepad.paragraphDialog.by")}
                      max={paragraphDialogDraft.specialIndent === "hanging" ? 50 : 100}
                      min={0}
                      step={0.1}
                      suffix="mm"
                      value={paragraphDialogDraft.specialIndentMm}
                      onChange={(value) => {
                        updateParagraphDialogDraft("specialIndentMm", value);
                        markParagraphDialogFieldsDirty(["specialIndent"]);
                      }}
                    />
                  </div>
                </fieldset>
      
                <fieldset className="notepad-paragraph-dialog-section">
                  <legend>{i18n.t("notepad.paragraphDialog.spacing")}</legend>
                  <div className="notepad-paragraph-dialog-grid is-two-column">
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.ribbon.paragraph.spaceBefore")}
                      label={i18n.t("notepad.paragraphDialog.before")}
                      max={144}
                      min={0}
                      step={0.5}
                      suffix="pt"
                      value={paragraphDialogDraft.spaceBeforePt}
                      onChange={(value) => updateParagraphDialogDraft("spaceBeforePt", value)}
                    />
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.ribbon.paragraph.spaceAfter")}
                      label={i18n.t("notepad.paragraphDialog.after")}
                      max={144}
                      min={0}
                      step={0.5}
                      suffix="pt"
                      value={paragraphDialogDraft.spaceAfterPt}
                      onChange={(value) => updateParagraphDialogDraft("spaceAfterPt", value)}
                    />
                    <label className="notepad-paragraph-dialog-field">
                      <span>{i18n.t("notepad.paragraphDialog.lineSpacing")}</span>
                      <HTMLSelect
                        aria-label={i18n.t("notepad.paragraphDialog.lineSpacing")}
                        fill
                        value={paragraphDialogDraft.lineSpacingMode}
                        onChange={(event) => {
                          const lineSpacingMode = event.currentTarget.value as "multiple" | "exact";
                         setParagraphDialogDraft((draft) => ({
                           ...draft,
                           lineSpacingMode,
                           lineSpacingValue: lineSpacingMode === "exact" ? "18" : "1.15"
                         }));
                         markParagraphDialogFieldsDirty(["lineSpacingMode", "lineSpacingValue"]);
                       }}
                     >
                       {paragraphDialogDraft.lineSpacingMode === "" ? <option value="" disabled /> : null}
                        <option value="multiple">{i18n.t("notepad.ribbon.paragraph.lineSpacing.multiple")}</option>
                        <option value="exact">{i18n.t("notepad.ribbon.paragraph.lineSpacing.exact")}</option>
                      </HTMLSelect>
                    </label>
                    <ParagraphDialogMetricField
                      ariaLabel={i18n.t("notepad.paragraphDialog.at")}
                      label={i18n.t("notepad.paragraphDialog.at")}
                      max={paragraphDialogDraft.lineSpacingMode === "exact" ? 96 : 3}
                      min={paragraphDialogDraft.lineSpacingMode === "exact" ? 8 : 1}
                      step={paragraphDialogDraft.lineSpacingMode === "exact" ? 0.5 : 0.05}
                      suffix={paragraphDialogDraft.lineSpacingMode === "exact" ? "pt" : "×"}
                      value={paragraphDialogDraft.lineSpacingValue}
                      disabled={paragraphDialogDraft.lineSpacingMode === ""}
                      onChange={(value) => {
                        updateParagraphDialogDraft("lineSpacingValue", value);
                        markParagraphDialogFieldsDirty(["lineSpacingMode"]);
                      }}
                    />
                  </div>
                  <Checkbox
                    className="notepad-paragraph-compact-spacing"
                    checked={paragraphDialogDraft.compactSpacing === true}
                    indeterminate={paragraphDialogDraft.compactSpacing === null}
                    label={i18n.t("notepad.paragraphDialog.compactSpacing")}
                    onChange={(event) => {
                      const compactSpacing = event.currentTarget.checked;
                      updateParagraphDialogDraft("compactSpacing", compactSpacing);
                    }}
                  />
                </fieldset>
                  </>
                ) : (
                <fieldset className="notepad-paragraph-dialog-section">
                  <legend>{i18n.t("notepad.paragraphDialog.linePageBreaks")}</legend>
                  <div className="notepad-paragraph-pagination-options">
                    <Checkbox
                      checked={paragraphDialogDraft.widowOrphanControl === true}
                      indeterminate={paragraphDialogDraft.widowOrphanControl === null}
                      label={i18n.t("notepad.ribbon.pagination.widowOrphanControl")}
                      onChange={(event) => {
                        const widowOrphanControl = event.currentTarget.checked;
                        updateParagraphDialogDraft("widowOrphanControl", widowOrphanControl);
                      }}
                    />
                    <Checkbox
                      checked={paragraphDialogDraft.keepWithNext === true}
                      indeterminate={paragraphDialogDraft.keepWithNext === null}
                      label={i18n.t("notepad.ribbon.pagination.keepWithNext")}
                      onChange={(event) => {
                        const keepWithNext = event.currentTarget.checked;
                        updateParagraphDialogDraft("keepWithNext", keepWithNext);
                      }}
                    />
                    <Checkbox
                      checked={paragraphDialogDraft.keepLinesTogether === true}
                      indeterminate={paragraphDialogDraft.keepLinesTogether === null}
                      label={i18n.t("notepad.ribbon.pagination.keepLinesTogether")}
                      onChange={(event) => {
                        const keepLinesTogether = event.currentTarget.checked;
                        updateParagraphDialogDraft("keepLinesTogether", keepLinesTogether);
                      }}
                    />
                    <Checkbox
                      checked={paragraphDialogDraft.pageBreakBefore === true}
                      indeterminate={paragraphDialogDraft.pageBreakBefore === null}
                      label={i18n.t("notepad.ribbon.pagination.pageBreakBefore")}
                      onChange={(event) => {
                        const pageBreakBefore = event.currentTarget.checked;
                        updateParagraphDialogDraft("pageBreakBefore", pageBreakBefore);
                      }}
                    />
                  </div>
                </fieldset>
                )}
      
                {paragraphDialogError ? <Callout intent="danger">{paragraphDialogError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button
                    className="notepad-paragraph-tabs-button"
                    text={i18n.t("notepad.tabStops.open")}
                    onClick={openTabStopDialog}
                  />
                  <Button text={i18n.t("notepad.paragraphDialog.cancel")} onClick={closeParagraphDialog} />
                  <Button intent="primary" text={i18n.t("notepad.paragraphDialog.apply")} onClick={() => applyParagraphDialog()} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-tab-stop-dialog"
              isOpen={tabStopDialogOpen}
              title={i18n.t("notepad.tabStops.title")}
              onClose={closeTabStopDialog}
            >
              <DialogBody>
                <div className="notepad-tab-stop-dialog-metrics">
                  <label className="notepad-paragraph-dialog-field">
                    <span>{i18n.t("notepad.tabStops.position")}</span>
                    <InputGroup
                      aria-label={i18n.t("notepad.tabStops.position")}
                      inputMode="decimal"
                      min={0.5}
                      max={300}
                      step={0.5}
                      type="number"
                      value={tabStopDialogDraft.positionMm}
                      onChange={(event) => {
                        const positionMm = event.currentTarget.value;
                        setTabStopDialogDraft((draft) => ({ ...draft, positionMm, selectedPositionMm: null }));
                      }}
                    />
                  </label>
                  <label className="notepad-paragraph-dialog-field">
                    <span>{i18n.t("notepad.tabStops.defaultInterval")}</span>
                    <InputGroup
                      aria-label={i18n.t("notepad.tabStops.defaultInterval")}
                      inputMode="decimal"
                      min={5}
                      max={40}
                      step={0.5}
                      type="number"
                      value={tabStopDialogDraft.defaultIntervalMm}
                      onChange={(event) => {
                        const defaultIntervalMm = event.currentTarget.value;
                        setTabStopDialogDraft((draft) => ({ ...draft, defaultIntervalMm }));
                      }}
                    />
                  </label>
                </div>
      
                <div className="notepad-tab-stop-dialog-workspace">
                  <div>
                    <span className="notepad-tab-stop-dialog-label">{i18n.t("notepad.tabStops.existing")}</span>
                    <div
                      className="notepad-tab-stop-list"
                      role="listbox"
                      aria-label={i18n.t("notepad.tabStops.existing")}
                    >
                      {tabStopDialogDraft.tabStops.length ? tabStopDialogDraft.tabStops.map((stop) => (
                        <Button
                          key={stop.positionMm}
                          active={tabStopDialogDraft.selectedPositionMm === stop.positionMm}
                          alignText="left"
                          aria-selected={tabStopDialogDraft.selectedPositionMm === stop.positionMm}
                          fill
                          minimal
                          role="option"
                          text={`${stop.positionMm} mm`}
                          onClick={() => selectTabStop(stop.positionMm)}
                        />
                      )) : <span className="notepad-tab-stop-list-empty">{i18n.t("notepad.tabStops.empty")}</span>}
                    </div>
                  </div>
      
                  <div className="notepad-tab-stop-options">
                    <fieldset className="notepad-tab-stop-choice-group">
                      <legend>{i18n.t("notepad.tabStops.alignment")}</legend>
                      {(["left", "center", "right", "decimal"] as const).map((alignment) => (
                        <label key={alignment}>
                          <input
                            checked={tabStopDialogDraft.alignment === alignment}
                            name="notepad-tab-stop-alignment"
                            type="radio"
                            value={alignment}
                            onChange={() => setTabStopDialogDraft((draft) => ({ ...draft, alignment }))}
                          />
                          {i18n.t(`notepad.ribbon.paragraph.tabStopAlignment.${alignment}`)}
                        </label>
                      ))}
                    </fieldset>
                    <fieldset className="notepad-tab-stop-choice-group">
                      <legend>{i18n.t("notepad.tabStops.leader")}</legend>
                      {(["none", "dots", "dashes", "line"] as const).map((leader) => (
                        <label key={leader}>
                          <input
                            checked={tabStopDialogDraft.leader === leader}
                            name="notepad-tab-stop-leader"
                            type="radio"
                            value={leader}
                            onChange={() => setTabStopDialogDraft((draft) => ({ ...draft, leader }))}
                          />
                          {i18n.t(`notepad.ribbon.paragraph.tabStopLeader.${leader}`)}
                        </label>
                      ))}
                    </fieldset>
                  </div>
                </div>
      
                <div className="notepad-tab-stop-dialog-actions">
                  <Button intent="primary" text={i18n.t("notepad.tabStops.set")} onClick={setTabStop} />
                  <Button
                    disabled={tabStopDialogDraft.selectedPositionMm === null}
                    text={i18n.t("notepad.tabStops.clear")}
                    onClick={clearSelectedTabStop}
                  />
                  <Button
                    disabled={!tabStopDialogDraft.tabStops.length}
                    text={i18n.t("notepad.tabStops.clearAll")}
                    onClick={() => {
                      setTabStopDialogDraft((draft) => ({
                        ...draft,
                        positionMm: "",
                        tabStops: [],
                        selectedPositionMm: null
                      }));
                      setTabStopDialogError(null);
                    }}
                  />
                </div>
                {tabStopDialogError ? <Callout intent="danger">{tabStopDialogError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  <Button text={i18n.t("notepad.paragraphDialog.cancel")} onClick={closeTabStopDialog} />
                  <Button intent="primary" text={i18n.t("notepad.paragraphDialog.apply")} onClick={applyTabStopDialog} />
                </>
              )} />
            </Dialog>
      <Dialog
              className="notepad-link-dialog"
              isOpen={linkDialogOpen}
              title={i18n.t("notepad.link.editor")}
              onClose={closeLinkDialog}
            >
              <DialogBody>
                <p className="notepad-link-helper">{i18n.t("notepad.link.helper")}</p>
                {!editorState.link && textFormatSelectionRef.current?.from === textFormatSelectionRef.current?.to ? (
                  <label className="notepad-link-field">
                    <span>{i18n.t("notepad.link.text")}</span>
                    <InputGroup
                      aria-label={i18n.t("notepad.link.text")}
                      placeholder={i18n.t("notepad.link.textPlaceholder")}
                      value={linkText}
                      onChange={(event) => setLinkText(event.currentTarget.value)}
                    />
                  </label>
                ) : linkText ? <div className="notepad-link-selection"><span>{i18n.t("notepad.link.text")}</span><strong>{linkText}</strong></div> : null}
                <label className="notepad-link-field">
                  <span>{i18n.t("notepad.link.url")}</span>
                  <InputGroup
                    aria-label={i18n.t("notepad.link.url")}
                    intent={linkError ? "danger" : "none"}
                    maxLength={2_048}
                    placeholder={i18n.t("notepad.link.placeholder")}
                    value={linkUrl}
                    onChange={(event) => {
                      setLinkUrl(event.currentTarget.value);
                      setLinkError(null);
                    }}
                  />
                </label>
                <label className="notepad-link-field">
                  <span>{i18n.t("notepad.link.title")}</span>
                  <InputGroup
                    aria-label={i18n.t("notepad.link.title")}
                    maxLength={500}
                    value={linkTitle}
                    onChange={(event) => setLinkTitle(event.currentTarget.value)}
                  />
                </label>
                <Checkbox
                  checked={linkTargetBlank}
                  label={i18n.t("notepad.link.openNewWindow")}
                  onChange={(event) => setLinkTargetBlank(event.currentTarget.checked)}
                />
                {linkError ? <Callout intent="danger">{linkError}</Callout> : null}
              </DialogBody>
              <DialogFooter actions={(
                <>
                  {editorState.link ? <Button intent="danger" text={i18n.t("notepad.link.remove")} onClick={removeLink} /> : null}
                  <Button text={i18n.t("notepad.link.cancel")} onClick={closeLinkDialog} />
                  <Button intent="primary" text={i18n.t("notepad.link.apply")} onClick={applyLink} />
                </>
              )} />
            </Dialog>
      
    </>
  );
}
