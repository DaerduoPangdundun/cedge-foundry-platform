import { describe, expect, it } from "vitest";
import {
  notepadRulerStateAtPosition,
  notepadRulerTabStopAtPosition,
  type NotepadRulerIndentState,
  type NotepadRulerMetrics
} from "./NotepadRuler";

const a4Metrics: NotepadRulerMetrics = {
  contentWidthMm: 170,
  leftMarginMm: 20,
  pageWidthMm: 210,
  rightMarginMm: 20
};

const zeroIndent: NotepadRulerIndentState = {
  firstLineIndentMm: 0,
  leftIndentMm: 0,
  rightIndentMm: 0
};

describe("Notepad horizontal ruler geometry", () => {
  it("creates a hanging indent while keeping the first line at its absolute position", () => {
    expect(notepadRulerStateAtPosition("hanging", 35, zeroIndent, a4Metrics)).toEqual({
      firstLineIndentMm: -15,
      leftIndentMm: 15,
      rightIndentMm: 0
    });
  });

  it("moves the whole paragraph without changing its relative first-line indent", () => {
    expect(notepadRulerStateAtPosition("left", 42.4, {
      firstLineIndentMm: 7.5,
      leftIndentMm: 12.5,
      rightIndentMm: 10
    }, a4Metrics)).toEqual({
      firstLineIndentMm: 7.5,
      leftIndentMm: 22.5,
      rightIndentMm: 10
    });
  });

  it("snaps first-line and right indents to governed half-millimetre values", () => {
    expect(notepadRulerStateAtPosition("firstLine", 32.3, {
      ...zeroIndent,
      leftIndentMm: 10
    }, a4Metrics).firstLineIndentMm).toBe(2.5);
    expect(notepadRulerStateAtPosition("right", 177.7, zeroIndent, a4Metrics).rightIndentMm).toBe(12.5);
  });

  it("keeps at least five millimetres of writable line width", () => {
    const constrained = notepadRulerStateAtPosition("right", 20, {
      firstLineIndentMm: 20,
      leftIndentMm: 100,
      rightIndentMm: 0
    }, a4Metrics);
    expect(constrained.rightIndentMm).toBe(45);
  });

  it("creates governed custom tab stops relative to the indented paragraph edge", () => {
    expect(notepadRulerTabStopAtPosition(72.4, 12.5, a4Metrics)).toBe(40);
    expect(notepadRulerTabStopAtPosition(31.9, 12.5, a4Metrics)).toBeNull();
    expect(notepadRulerTabStopAtPosition(190, 12.5, a4Metrics)).toBeNull();
  });

  it("bounds tab stops to the active page column instead of the full writable page", () => {
    const firstColumn: NotepadRulerMetrics = {
      contentWidthMm: 80,
      leftMarginMm: 20,
      pageWidthMm: 210,
      rightMarginMm: 110
    };
    expect(notepadRulerTabStopAtPosition(70, 0, firstColumn)).toBe(50);
    expect(notepadRulerTabStopAtPosition(105, 0, firstColumn)).toBeNull();
  });
});
