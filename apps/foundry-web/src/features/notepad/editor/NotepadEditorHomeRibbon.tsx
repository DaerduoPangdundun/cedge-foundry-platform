import {
  Button,
  ButtonGroup,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import type { CSSProperties } from "react";
import {
  type NotepadFontFamily,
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
  type NotepadBulletListStyle,
  type NotepadNumberingStyle,
  type NotepadParagraphStyle
} from "#shared/notepad";
import type { NotepadChangeCaseMode } from "#notepad-runtime/editor";
import type { NotepadEditorController } from "./useNotepadEditorComposition";

export function NotepadEditorHomeRibbon({ controller }: { controller: NotepadEditorController }) {
  const {
    i18n,
    editor,
    editorState,
    ribbonTab,
    quickFontColor,
    quickHighlightColor,
    fontSizeDraft,
    setFontSizeDraft,
    showFormattingMarks,
    setShowFormattingMarks,
    navigationOpen,
    setNavigationOpen,
    activeReferencePanel,
    internalClipboardAvailable,
    formatPainterActive,
    fontFamilySelectRef,
    fontSizeInputRef,
    textFormatSelectionRef,
    openAdvancedFontDialog,
    openParagraphDecorationDialog,
    startFormatPainter,
    toggleFormatPainter,
    copyOrCutSelection,
    pasteClipboard,
    updateTextStyle,
    updateTextHighlight,
    chooseFontColor,
    chooseHighlightColor,
    changeTextCase,
    stepFontSize,
    commitFontSizeDraft,
    applyFontSizePreset,
    applyQuickParagraphSpacing,
    openParagraphDialog,
    changeParagraphIndent,
    chooseUnderlineStyle,
    toggleQuickUnderline,
    toggleUniformMark,
    updateStrike,
    toggleQuickParagraphShading,
    toggleQuickParagraphBorder,
    updateParagraphStyle,
    applyBulletListStyle,
    applyNumberingListStyle,
    applyMultilevelList,
    rememberTextFormatSelection,
    openNavigationSearch,
    openSortDialog,
    wordFontSizePresets,
    RibbonGroup,
    paragraphStyleQuickOptions,
    paragraphStyleMoreOptions,
    bulletListStyleOptions,
    numberingStyleOptions
  } = controller;
  if (!editor) return null;
  return (
    <>
                    {ribbonTab === "home" ? (
                      <>
                        <RibbonGroup className="notepad-ribbon-group--clipboard" label={i18n.t("notepad.ribbon.group.clipboard")}>
                          <div className="notepad-word-clipboard">
                            <Button
                              className="notepad-word-paste"
                              disabled={!editor.isEditable || (!internalClipboardAvailable && !navigator.clipboard?.readText)}
                              icon="clipboard"
                              text={i18n.t("notepad.ribbon.clipboard.paste")}
                              onClick={() => void pasteClipboard()}
                            />
                            <Button
                              minimal
                              small
                              disabled={!editor.isEditable || editor.state.selection.empty}
                              icon="cut"
                              text={i18n.t("notepad.ribbon.clipboard.cut")}
                              onClick={() => void copyOrCutSelection("cut")}
                            />
                            <Button
                              minimal
                              small
                              disabled={editor.state.selection.empty}
                              icon="duplicate"
                              text={i18n.t("notepad.ribbon.clipboard.copy")}
                              onClick={() => void copyOrCutSelection("copy")}
                            />
                            <Button
                              active={formatPainterActive}
                              minimal
                              small
                              disabled={!editor.isEditable || (!formatPainterActive && !editorState.paragraphStyleAvailable)}
                              icon="style"
                              text={i18n.t("notepad.ribbon.clipboard.formatPainter")}
                              onClick={toggleFormatPainter}
                              onDoubleClick={() => startFormatPainter(true)}
                            />
                          </div>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--font" label={i18n.t("notepad.ribbon.group.font")}>
                          <div
                            className="notepad-font-controls notepad-font-controls--word"
                          >
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.family")}
                              disabled={!editor.isEditable}
                              minimal
                              ref={fontFamilySelectRef}
                              value={editorState.fontFamily ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                fontFamily: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadFontFamily
                                  : null
                              })}
                            >
                              <option value="">{editorState.fontFamilyMixed ? "" : i18n.t("notepad.ribbon.font.default")}</option>
                              <option value="microsoftYaHei">Microsoft YaHei</option>
                              <option value="simsun">SimSun</option>
                              <option value="ibmPlexSans">IBM Plex Sans</option>
                              <option value="arial">Arial</option>
                              <option value="timesNewRoman">Times New Roman</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.language")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.language ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                language: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadTextLanguage
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("language") ? "" : i18n.t("notepad.ribbon.font.language.auto")}</option>
                              <option value="zh-CN">{i18n.t("notepad.ribbon.font.language.zhCN")}</option>
                              <option value="zh-HK">{i18n.t("notepad.ribbon.font.language.zhHK")}</option>
                              <option value="en-US">{i18n.t("notepad.ribbon.font.language.enUS")}</option>
                              <option value="ja-JP">{i18n.t("notepad.ribbon.font.language.jaJP")}</option>
                              <option value="de-DE">{i18n.t("notepad.ribbon.font.language.deDE")}</option>
                            </HTMLSelect>
                            <div className="notepad-font-size-combo">
                              <InputGroup
                                aria-label={i18n.t("notepad.ribbon.font.size")}
                                className="notepad-font-size-input"
                                disabled={!editor.isEditable}
                                inputRef={fontSizeInputRef}
                                inputMode="decimal"
                                max={96}
                                min={6}
                                placeholder={editorState.fontSizePtMixed ? "" : i18n.t("notepad.ribbon.font.defaultSize")}
                                step={0.5}
                                type="number"
                                value={fontSizeDraft}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onBlur={(event) => commitFontSizeDraft(event.currentTarget.value)}
                                onChange={(event) => setFontSizeDraft(event.currentTarget.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    event.currentTarget.blur();
                                  } else if (event.key === "Escape") {
                                    setFontSizeDraft(editorState.fontSizePt === null ? "" : String(editorState.fontSizePt));
                                    event.currentTarget.blur();
                                  }
                                }}
                              />
                              <HTMLSelect
                                className="notepad-font-size-presets"
                                aria-label={i18n.t("notepad.ribbon.font.sizePresets")}
                                disabled={!editor.isEditable}
                                minimal
                                value={wordFontSizePresets.some((fontSizePt) => fontSizePt === editorState.fontSizePt)
                                  ? String(editorState.fontSizePt)
                                  : ""}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onChange={(event) => applyFontSizePreset(Number(event.currentTarget.value))}
                              >
                                <option value="" disabled>{i18n.t("notepad.ribbon.font.sizePresets")}</option>
                                {wordFontSizePresets.map((fontSizePt) => (
                                  <option key={fontSizePt} value={fontSizePt}>{fontSizePt}</option>
                                ))}
                              </HTMLSelect>
                            </div>
                            <div className="notepad-ribbon-split-command notepad-font-color-split">
                              <Button
                                className="notepad-font-color-main"
                                disabled={!editor.isEditable}
                                minimal
                                text="A"
                                aria-label={i18n.t("notepad.ribbon.font.applyColor")}
                                style={{ "--notepad-quick-font-color": quickFontColor ?? "#20252b" } as CSSProperties}
                                onMouseDown={rememberTextFormatSelection}
                                onClick={() => updateTextStyle({ color: quickFontColor })}
                              />
                              <HTMLSelect
                                className="notepad-color-split-select"
                                aria-label={i18n.t("notepad.ribbon.font.color")}
                                disabled={!editor.isEditable}
                                minimal
                                value={editorState.textColor ?? ""}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onChange={(event) => chooseFontColor(event.currentTarget.value || null)}
                              >
                                <option value="">{editorState.textColorMixed ? "" : i18n.t("notepad.ribbon.font.automaticColor")}</option>
                                <option value="#20252b">{i18n.t("notepad.ribbon.font.color.black")}</option>
                                <option value="#1f5f99">{i18n.t("notepad.ribbon.font.color.blue")}</option>
                                <option value="#c23030">{i18n.t("notepad.ribbon.font.color.red")}</option>
                                <option value="#287a45">{i18n.t("notepad.ribbon.font.color.green")}</option>
                              </HTMLSelect>
                            </div>
                            <div className="notepad-ribbon-split-command notepad-font-color-split">
                              <Button
                                className="notepad-highlight-color-main"
                                disabled={!editor.isEditable}
                                minimal
                                text="ab"
                                aria-label={i18n.t("notepad.ribbon.font.applyHighlight")}
                                style={{ "--notepad-quick-highlight-color": quickHighlightColor ?? "transparent" } as CSSProperties}
                                onMouseDown={rememberTextFormatSelection}
                                onClick={() => updateTextHighlight(quickHighlightColor)}
                              />
                              <HTMLSelect
                                className="notepad-color-split-select"
                                aria-label={i18n.t("notepad.ribbon.font.highlightColor")}
                                disabled={!editor.isEditable}
                                minimal
                                value={editorState.highlightColor ?? ""}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onChange={(event) => chooseHighlightColor(event.currentTarget.value || null)}
                              >
                                <option value="">{editorState.highlightColorMixed ? "" : i18n.t("notepad.ribbon.font.highlight.none")}</option>
                                <option value="#fff2a8">{i18n.t("notepad.ribbon.font.highlight.yellow")}</option>
                                <option value="#cce8ff">{i18n.t("notepad.ribbon.font.highlight.blue")}</option>
                                <option value="#d7f2df">{i18n.t("notepad.ribbon.font.highlight.green")}</option>
                                <option value="#ffd9e2">{i18n.t("notepad.ribbon.font.highlight.pink")}</option>
                                <option value="#e5e7eb">{i18n.t("notepad.ribbon.font.highlight.gray")}</option>
                              </HTMLSelect>
                            </div>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.characterSpacing")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.letterSpacingPt ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                letterSpacingPt: event.currentTarget.value ? Number(event.currentTarget.value) : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("letterSpacingPt") ? "" : i18n.t("notepad.ribbon.font.defaultSpacing")}</option>
                              {[-1, -0.5, 0, 0.5, 1, 2, 3].map((spacing) => (
                                <option key={spacing} value={spacing}>{spacing} pt</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.horizontalScale")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.horizontalScalePercent ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                horizontalScalePercent: event.currentTarget.value ? Number(event.currentTarget.value) : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("horizontalScalePercent") ? "" : i18n.t("notepad.ribbon.font.defaultScale")}</option>
                              {[80, 90, 100, 110, 120, 150].map((scale) => (
                                <option key={scale} value={scale}>{scale}%</option>
                              ))}
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.characterCase")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.characterCase ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                characterCase: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadCharacterCase
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("characterCase") ? "" : i18n.t("notepad.ribbon.font.case.normal")}</option>
                              <option value="uppercase">{i18n.t("notepad.ribbon.font.case.uppercase")}</option>
                              <option value="smallCaps">{i18n.t("notepad.ribbon.font.case.smallCaps")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.emphasisStyle")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.emphasisStyle ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                emphasisStyle: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadTextEmphasisStyle
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("emphasisStyle") ? "" : i18n.t("notepad.ribbon.font.emphasis.none")}</option>
                              <option value="dot">{i18n.t("notepad.ribbon.font.emphasis.dot")}</option>
                              <option value="circle">{i18n.t("notepad.ribbon.font.emphasis.circle")}</option>
                              <option value="sesame">{i18n.t("notepad.ribbon.font.emphasis.sesame")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.emphasisPosition")}
                              disabled={!editor.isEditable || !editorState.emphasisStyle}
                              minimal
                              value={editorState.emphasisPosition ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                emphasisPosition: event.currentTarget.value as NotepadTextEmphasisPosition
                              })}
                            >
                              {editorState.mixedTextStyleAttributes.includes("emphasisPosition") ? <option value="" disabled /> : null}
                              <option value="over">{i18n.t("notepad.ribbon.font.emphasis.over")}</option>
                              <option value="under">{i18n.t("notepad.ribbon.font.emphasis.under")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.kerning")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.fontKerning ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                fontKerning: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadFontKerningMode
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("fontKerning") ? "" : i18n.t("notepad.ribbon.font.kerning.default")}</option>
                              <option value="auto">{i18n.t("notepad.ribbon.font.kerning.auto")}</option>
                              <option value="normal">{i18n.t("notepad.ribbon.font.kerning.normal")}</option>
                              <option value="none">{i18n.t("notepad.ribbon.font.kerning.none")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.ligatures")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.fontLigatures ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                fontLigatures: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadFontLigatureMode
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("fontLigatures") ? "" : i18n.t("notepad.ribbon.font.ligatures.default")}</option>
                              <option value="common">{i18n.t("notepad.ribbon.font.ligatures.common")}</option>
                              <option value="none">{i18n.t("notepad.ribbon.font.ligatures.none")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.numericSpacing")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.numericSpacing ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                numericSpacing: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadNumericSpacingMode
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("numericSpacing") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultSpacing")}</option>
                              <option value="proportional">{i18n.t("notepad.ribbon.font.numeric.proportional")}</option>
                              <option value="tabular">{i18n.t("notepad.ribbon.font.numeric.tabular")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.numericFigure")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.numericFigure ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                numericFigure: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadNumericFigureMode
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("numericFigure") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultFigure")}</option>
                              <option value="lining">{i18n.t("notepad.ribbon.font.numeric.lining")}</option>
                              <option value="oldstyle">{i18n.t("notepad.ribbon.font.numeric.oldstyle")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.numericFraction")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.numericFraction ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({
                                numericFraction: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadNumericFractionMode
                                  : null
                              })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("numericFraction") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultFraction")}</option>
                              <option value="diagonal">{i18n.t("notepad.ribbon.font.numeric.diagonal")}</option>
                              <option value="stacked">{i18n.t("notepad.ribbon.font.numeric.stacked")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.slashedZero")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.slashedZero ? "slashed" : ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateTextStyle({ slashedZero: event.currentTarget.value ? true : null })}
                            >
                              <option value="">{editorState.mixedTextStyleAttributes.includes("slashedZero") ? "" : i18n.t("notepad.ribbon.font.numeric.defaultZero")}</option>
                              <option value="slashed">{i18n.t("notepad.ribbon.font.numeric.slashedZero")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.strikeStyle")}
                              disabled={!editor.isEditable}
                              minimal
                              value={editorState.strike ? editorState.strikeStyle ?? "single" : ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateStrike({
                                strikeStyle: event.currentTarget.value
                                  ? event.currentTarget.value as NotepadStrikeStyle
                                  : null
                              })}
                            >
                              <option value="">{editorState.strikeStyleMixed ? "" : i18n.t("notepad.ribbon.font.strike.none")}</option>
                              <option value="single">{i18n.t("notepad.ribbon.font.strike.single")}</option>
                              <option value="double">{i18n.t("notepad.ribbon.font.strike.double")}</option>
                            </HTMLSelect>
                            <HTMLSelect
                              aria-label={i18n.t("notepad.ribbon.font.strikeColor")}
                              disabled={!editor.isEditable || !editorState.strike}
                              minimal
                              value={editorState.strikeColor ?? ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateStrike({ strikeColor: event.currentTarget.value || null })}
                            >
                              <option value="">{editorState.strikeColorMixed ? "" : i18n.t("notepad.ribbon.font.strike.currentColor")}</option>
                              <option value="#20252b">{i18n.t("notepad.ribbon.font.color.black")}</option>
                              <option value="#1f5f99">{i18n.t("notepad.ribbon.font.color.blue")}</option>
                              <option value="#c23030">{i18n.t("notepad.ribbon.font.color.red")}</option>
                              <option value="#287a45">{i18n.t("notepad.ribbon.font.color.green")}</option>
                            </HTMLSelect>
                          </div>
                          <ButtonGroup minimal>
                            <Button disabled={!editor.isEditable} text="A↑" aria-label={i18n.t("notepad.ribbon.font.grow")} onClick={() => stepFontSize(1)} />
                            <Button disabled={!editor.isEditable} text="A↓" aria-label={i18n.t("notepad.ribbon.font.shrink")} onClick={() => stepFontSize(-1)} />
                            <Button active={editorState.bold === true} disabled={!editor.isEditable} icon="bold" aria-label={i18n.t("notepad.command.bold")} onClick={() => toggleUniformMark("bold")} />
                            <Button active={editorState.italic === true} disabled={!editor.isEditable} icon="italic" aria-label={i18n.t("notepad.command.italic")} onClick={() => toggleUniformMark("italic")} />
                            <div className="notepad-ribbon-split-command notepad-underline-split-command">
                              <Button
                                active={editorState.underline === true}
                                disabled={!editor.isEditable}
                                icon="underline"
                                aria-label={i18n.t("notepad.command.underline")}
                                onMouseDown={rememberTextFormatSelection}
                                onClick={toggleQuickUnderline}
                              />
                              <HTMLSelect
                                className="notepad-underline-split-select"
                                aria-label={i18n.t("notepad.ribbon.font.underlineStyle")}
                                disabled={!editor.isEditable}
                                minimal
                                value={editorState.underline === true && editorState.underlineStyle ? editorState.underlineStyle : ""}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onChange={(event) => chooseUnderlineStyle(
                                  event.currentTarget.value
                                    ? event.currentTarget.value as NotepadUnderlineStyle
                                    : null
                                )}
                              >
                                <option value="">{editorState.underlineStyleMixed ? "" : i18n.t("notepad.ribbon.font.underline.none")}</option>
                                <option value="single">{i18n.t("notepad.ribbon.font.underline.single")}</option>
                                <option value="double">{i18n.t("notepad.ribbon.font.underline.double")}</option>
                                <option value="dotted">{i18n.t("notepad.ribbon.font.underline.dotted")}</option>
                                <option value="dashed">{i18n.t("notepad.ribbon.font.underline.dashed")}</option>
                                <option value="wavy">{i18n.t("notepad.ribbon.font.underline.wavy")}</option>
                              </HTMLSelect>
                            </div>
                            <Button active={editorState.strike === true} disabled={!editor.isEditable} icon="strikethrough" aria-label={i18n.t("notepad.command.strike")} onClick={() => updateStrike({ strikeStyle: editorState.strike === true ? null : "single" })} />
                            <HTMLSelect
                              className="notepad-change-case-select"
                              aria-label={i18n.t("notepad.ribbon.font.changeCase")}
                              disabled={!editor.isEditable}
                              minimal
                              value=""
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => changeTextCase(event.currentTarget.value as NotepadChangeCaseMode)}
                            >
                              <option value="" disabled>Aa</option>
                              <option value="sentenceCase">{i18n.t("notepad.ribbon.font.changeCase.sentenceCase")}</option>
                              <option value="lowercase">{i18n.t("notepad.ribbon.font.changeCase.lowercase")}</option>
                              <option value="uppercase">{i18n.t("notepad.ribbon.font.changeCase.uppercase")}</option>
                              <option value="capitalizeEachWord">{i18n.t("notepad.ribbon.font.changeCase.capitalizeEachWord")}</option>
                              <option value="toggleCase">{i18n.t("notepad.ribbon.font.changeCase.toggleCase")}</option>
                            </HTMLSelect>
                            <Button
                              active={editorState.baselinePosition === "superscript"}
                              disabled={!editor.isEditable}
                              text="x²"
                              aria-label={i18n.t("notepad.ribbon.font.superscript")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={() => updateTextStyle({
                                baselinePosition: editorState.baselinePosition === "superscript" ? null : "superscript"
                              })}
                            />
                            <Button
                              active={editorState.baselinePosition === "subscript"}
                              disabled={!editor.isEditable}
                              text="x₂"
                              aria-label={i18n.t("notepad.ribbon.font.subscript")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={() => updateTextStyle({
                                baselinePosition: editorState.baselinePosition === "subscript" ? null : "subscript"
                              })}
                            />
                            <Button
                              disabled={!editor.isEditable || (!editorState.hasDirectTextFormatting && !editorState.hasParagraphFormat)}
                              icon="reset"
                              aria-label={i18n.t("notepad.ribbon.font.clear")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={() => {
                                const chain = editor.chain().focus();
                                const selection = textFormatSelectionRef.current;
                                if (selection) chain.setTextSelection(selection);
                                chain.clearNotepadFormatting().run();
                                textFormatSelectionRef.current = null;
                              }}
                            />
                            <Button
                              className="notepad-font-advanced-toggle"
                              minimal
                              small
                              icon="chevron-down"
                              aria-label={i18n.t("notepad.ribbon.font.more")}
                              title={i18n.t("notepad.ribbon.font.more")}
                              onMouseDown={rememberTextFormatSelection}
                              onClick={() => editor && openAdvancedFontDialog(editor)}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--paragraph" label={i18n.t("notepad.ribbon.group.paragraph")}>
                          <div className="notepad-word-paragraph-matrix">
                            <ButtonGroup minimal>
                              <div className="notepad-ribbon-split-command notepad-list-split-command">
                                <Button active={editorState.bulletList} disabled={!editor.isEditable} icon="properties" aria-label={i18n.t("notepad.block.insert.bulletedList")} onClick={() => editor.chain().focus().toggleNotepadList("bulletList").run()} />
                                <HTMLSelect
                                  className="notepad-list-split-select"
                                  aria-label={i18n.t("notepad.ribbon.list.bulletStyle")}
                                  disabled={!editor.isEditable}
                                  minimal
                                  value={editorState.bulletList ? editorState.bulletListStyle ?? "" : ""}
                                  onFocus={rememberTextFormatSelection}
                                  onMouseDown={rememberTextFormatSelection}
                                  onChange={(event) => applyBulletListStyle(event.currentTarget.value as NotepadBulletListStyle)}
                                >
                                  <option value="" disabled>{i18n.t("notepad.ribbon.list.bulletStyle")}</option>
                                  {bulletListStyleOptions.map(({ style, label }) => (
                                    <option key={style} value={style}>{i18n.t(label)}</option>
                                  ))}
                                </HTMLSelect>
                              </div>
                              <div className="notepad-ribbon-split-command notepad-list-split-command">
                                <Button active={editorState.orderedList} disabled={!editor.isEditable} icon="numbered-list" aria-label={i18n.t("notepad.block.insert.numberedList")} onClick={() => editor.chain().focus().toggleNotepadList("orderedList").run()} />
                                <HTMLSelect
                                  className="notepad-list-split-select"
                                  aria-label={i18n.t("notepad.ribbon.list.numberingStyle")}
                                  disabled={!editor.isEditable}
                                  minimal
                                  value={editorState.orderedList ? editorState.numberingStyle ?? "" : ""}
                                  onFocus={rememberTextFormatSelection}
                                  onMouseDown={rememberTextFormatSelection}
                                  onChange={(event) => applyNumberingListStyle(event.currentTarget.value as NotepadNumberingStyle)}
                                >
                                  <option value="" disabled>{i18n.t("notepad.ribbon.list.numberingStyle")}</option>
                                  {numberingStyleOptions.map(({ style, label }) => (
                                    <option key={style} value={style}>{i18n.t(label)}</option>
                                  ))}
                                </HTMLSelect>
                              </div>
                              <Button
                                active={editorState.multilevelList}
                                disabled={!editor.isEditable}
                                text="1.1"
                                aria-label={i18n.t("notepad.ribbon.paragraph.multilevelList")}
                                onClick={applyMultilevelList}
                              />
                              <Button
                                disabled={!editor.isEditable || !editorState.paragraphFormatAvailable}
                                text="←"
                                aria-label={i18n.t("notepad.ribbon.paragraph.decreaseIndent")}
                                onClick={() => changeParagraphIndent(-1)}
                              />
                              <Button
                                disabled={!editor.isEditable || !editorState.paragraphFormatAvailable}
                                text="→"
                                aria-label={i18n.t("notepad.ribbon.paragraph.increaseIndent")}
                                onClick={() => changeParagraphIndent(1)}
                              />
                              <Button
                                disabled={!editor.isEditable || !editorState.sortableSelection}
                                text="A↓"
                                aria-label={i18n.t("notepad.ribbon.paragraph.sort")}
                                onClick={openSortDialog}
                              />
                              <Button
                                active={showFormattingMarks}
                                text="¶"
                                aria-label={i18n.t("notepad.ribbon.paragraph.showMarks")}
                                onClick={() => setShowFormattingMarks((visible) => !visible)}
                              />
                            </ButtonGroup>
                            <ButtonGroup minimal>
                              <Button active={editorState.alignLeft} disabled={!editor.isEditable} icon="align-left" aria-label={i18n.t("notepad.command.alignLeft")} onClick={() => editor.chain().focus().setTextAlign("left").run()} />
                              <Button active={editorState.alignCenter} disabled={!editor.isEditable} icon="align-center" aria-label={i18n.t("notepad.command.alignCenter")} onClick={() => editor.chain().focus().setTextAlign("center").run()} />
                              <Button active={editorState.alignRight} disabled={!editor.isEditable} icon="align-right" aria-label={i18n.t("notepad.command.alignRight")} onClick={() => editor.chain().focus().setTextAlign("right").run()} />
                              <Button active={editorState.alignJustify} disabled={!editor.isEditable} icon="align-justify" aria-label={i18n.t("notepad.ribbon.paragraph.justify")} onClick={() => editor.chain().focus().setTextAlign("justify").run()} />
                              <HTMLSelect
                                className="notepad-line-spacing-quick"
                                aria-label={i18n.t("notepad.ribbon.paragraph.lineSpacingQuick")}
                                disabled={!editor.isEditable || !editorState.paragraphFormatAvailable}
                                minimal
                                value={editorState.lineSpacingMode === null || editorState.lineSpacingValueMixed
                                  ? ""
                                  : editorState.lineSpacingMode === "exact"
                                    ? "exact"
                                    : String(editorState.lineSpacing ?? 1.15)}
                                onFocus={rememberTextFormatSelection}
                                onMouseDown={rememberTextFormatSelection}
                                onChange={(event) => applyQuickParagraphSpacing(event.currentTarget.value)}
                              >
                                {editorState.lineSpacingMode === null || editorState.lineSpacingValueMixed
                                  ? <option value="" disabled />
                                  : null}
                                <option value="1">↕ 1.0</option>
                                 <option value="1.15">↕ 1.15</option>
                                 <option value="1.5">↕ 1.5</option>
                                <option value="2">↕ 2.0</option>
                                 <option value="2.5">↕ 2.5</option>
                                <option value="3">↕ 3.0</option>
                                {editorState.lineSpacingMode === "exact" && !editorState.lineSpacingValueMixed
                                  ? <option value="exact" disabled>↕ {editorState.exactLineSpacingPt ?? 18} pt</option>
                                  : null}
                                <option disabled>────────</option>
                                {!editorState.spaceBeforePtMixed && (editorState.spaceBeforePt ?? 0) > 0
                                  ? <option value="removeSpaceBefore">{i18n.t("notepad.ribbon.paragraph.spacing.removeBefore")}</option>
                                  : <option value="addSpaceBefore">{i18n.t("notepad.ribbon.paragraph.spacing.addBefore")}</option>}
                                {!editorState.spaceAfterPtMixed && (editorState.spaceAfterPt ?? 8) > 0
                                  ? <option value="removeSpaceAfter">{i18n.t("notepad.ribbon.paragraph.spacing.removeAfter")}</option>
                                  : <option value="addSpaceAfter">{i18n.t("notepad.ribbon.paragraph.spacing.addAfter")}</option>}
                                <option value="options">{i18n.t("notepad.ribbon.paragraph.spacing.options")}</option>
                              </HTMLSelect>
                              <div className="notepad-ribbon-split-command">
                                <Button
                                  active={Boolean(editorState.paragraphBackgroundColor)}
                                  disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                                  text="▧"
                                  aria-label={i18n.t("notepad.ribbon.paragraph.shadingQuick")}
                                  onClick={toggleQuickParagraphShading}
                                />
                                <Button
                                  disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                                  text="▾"
                                  aria-label={i18n.t("notepad.paragraphDecoration.shadingMenu")}
                                  onMouseDown={rememberTextFormatSelection}
                                  onClick={() => openParagraphDecorationDialog("shading")}
                                />
                              </div>
                              <div className="notepad-ribbon-split-command">
                                <Button
                                  active={Boolean(editorState.paragraphBorderStyle)}
                                  disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                                  text="▦"
                                  aria-label={i18n.t("notepad.ribbon.paragraph.bordersQuick")}
                                  onClick={toggleQuickParagraphBorder}
                                />
                                <Button
                                  disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                                  text="▾"
                                  aria-label={i18n.t("notepad.paragraphDecoration.bordersMenu")}
                                  onMouseDown={rememberTextFormatSelection}
                                  onClick={() => openParagraphDecorationDialog("borders")}
                                />
                              </div>
                            </ButtonGroup>
                          </div>
                          <Button
                            className="notepad-paragraph-dialog-launcher"
                            disabled={!editor.isEditable || !editorState.paragraphFormatAvailable}
                            minimal
                            small
                            text="↘"
                            aria-label={i18n.t("notepad.paragraphDialog.open")}
                            title={i18n.t("notepad.paragraphDialog.open")}
                            onMouseDown={rememberTextFormatSelection}
                            onClick={openParagraphDialog}
                          />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--styles" label={i18n.t("notepad.ribbon.group.styles")}>
                          <div className="notepad-style-gallery">
                            <div className="notepad-style-gallery-grid">
                              {paragraphStyleQuickOptions.map(({ style, label }) => (
                                <Button
                                  key={style}
                                  className={`notepad-style-card notepad-style-card--${style}`}
                                  active={editorState.paragraphStyle === style}
                                  disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                                  minimal
                                  text={i18n.t(label)}
                                  onMouseDown={rememberTextFormatSelection}
                                  onClick={() => updateParagraphStyle(style)}
                                />
                              ))}
                            </div>
                            <HTMLSelect
                              className="notepad-style-gallery-more"
                              aria-label={i18n.t("notepad.ribbon.style.more")}
                              disabled={!editor.isEditable || !editorState.paragraphStyleAvailable}
                              minimal
                              value={paragraphStyleMoreOptions.some(({ style }) => style === editorState.paragraphStyle)
                                ? editorState.paragraphStyle ?? ""
                                : ""}
                              onFocus={rememberTextFormatSelection}
                              onMouseDown={rememberTextFormatSelection}
                              onChange={(event) => updateParagraphStyle(event.currentTarget.value as NotepadParagraphStyle)}
                            >
                              <option value="" disabled>{i18n.t("notepad.ribbon.style.more")}</option>
                              {paragraphStyleMoreOptions.map(({ style, label }) => (
                                <option key={style} value={style}>{i18n.t(label)}</option>
                              ))}
                            </HTMLSelect>
                          </div>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--editing" label={i18n.t("notepad.ribbon.group.editing")}>
                          <ButtonGroup minimal vertical>
                            <Button active={navigationOpen && !activeReferencePanel} icon="search" text={i18n.t("notepad.navigation.find")} onClick={() => {
                              if (navigationOpen && !activeReferencePanel) setNavigationOpen(false);
                              else openNavigationSearch("find");
                            }} />
                            <Button icon="exchange" text={i18n.t("notepad.ribbon.editing.replace")} onClick={() => openNavigationSearch("replace")} />
                            <Button
                              icon="selection"
                              text={i18n.t("notepad.ribbon.editing.select")}
                              onClick={() => editor.chain().focus().selectAll().run()}
                            />
                          </ButtonGroup>
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--voice" label={i18n.t("notepad.ribbon.group.voice")}>
                          <Button disabled icon="microphone" text={i18n.t("notepad.ribbon.voice.dictate")} />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--editor" label={i18n.t("notepad.ribbon.group.editor")}>
                          <Button disabled icon="edit" text={i18n.t("notepad.ribbon.editor.open")} />
                        </RibbonGroup>
                        <RibbonGroup className="notepad-ribbon-group--addins" label={i18n.t("notepad.ribbon.group.addins")}>
                          <Button disabled icon="applications" text={i18n.t("notepad.ribbon.addins.open")} />
                        </RibbonGroup>
                      </>
                    ) : null}
      
    </>
  );
}
