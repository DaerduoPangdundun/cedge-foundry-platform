import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  notepadPageDimensionsMm,
  resolveNotepadEffectiveHorizontalMargins,
  type NotepadPageSetup,
  type NotepadParagraphFormatAttributes,
  type NotepadTabStop,
  type NotepadTabStopAlignment,
  type NotepadTabStopLeader
} from "#shared/notepad";

export type NotepadRulerMarker = "firstLine" | "hanging" | "left" | "right";

export interface NotepadRulerIndentState {
  firstLineIndentMm: number;
  leftIndentMm: number;
  rightIndentMm: number;
}

export interface NotepadRulerMetrics {
  contentWidthMm: number;
  leftMarginMm: number;
  pageWidthMm: number;
  rightMarginMm: number;
}

export function NotepadRuler({
  disabled,
  contentLeftMm,
  contentWidthMm,
  firstLineIndentMm,
  firstLineIndentMixed,
  labels,
  leftIndentMm,
  leftIndentMixed,
  pageIndex,
  pageSetup,
  rightIndentMm,
  rightIndentMixed,
  tabStopAlignment,
  tabStopLeader,
  tabStops,
  onChange,
  onRememberSelection
}: {
  disabled: boolean;
  contentLeftMm?: number;
  contentWidthMm?: number;
  firstLineIndentMm: number | null;
  firstLineIndentMixed: boolean;
  labels: {
    ruler: string;
    firstLine: string;
    hanging: string;
    left: string;
    right: string;
    addTabStop: string;
    removeTabStop: string;
  };
  leftIndentMm: number | null;
  leftIndentMixed: boolean;
  pageIndex: number;
  pageSetup: NotepadPageSetup;
  rightIndentMm: number | null;
  rightIndentMixed: boolean;
  tabStopAlignment: NotepadTabStopAlignment;
  tabStopLeader: NotepadTabStopLeader;
  tabStops: readonly NotepadTabStop[] | null;
  onChange: (patch: NotepadParagraphFormatAttributes) => void;
  onRememberSelection: () => void;
}) {
  const rulerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<NotepadRulerMarker | null>(null);
  const current = useMemo<NotepadRulerIndentState>(() => ({
    firstLineIndentMm: firstLineIndentMm ?? 0,
    leftIndentMm: leftIndentMm ?? 0,
    rightIndentMm: rightIndentMm ?? 0
  }), [firstLineIndentMm, leftIndentMm, rightIndentMm]);
  const [preview, setPreview] = useState(current);
  const dimensions = notepadPageDimensionsMm(pageSetup);
  const margins = resolveNotepadEffectiveHorizontalMargins(pageSetup, pageIndex);
  const activeContentLeftMm = contentLeftMm ?? margins.leftMm;
  const activeContentWidthMm = contentWidthMm
    ?? dimensions.widthMm - margins.leftMm - margins.rightMm;
  const metrics: NotepadRulerMetrics = {
    contentWidthMm: activeContentWidthMm,
    leftMarginMm: activeContentLeftMm,
    pageWidthMm: dimensions.widthMm,
    rightMarginMm: Math.max(0, dimensions.widthMm - activeContentLeftMm - activeContentWidthMm)
  };

  useEffect(() => {
    if (!dragging) setPreview(current);
  }, [current, dragging]);

  const markerPositions = {
    firstLine: metrics.leftMarginMm + preview.leftIndentMm + preview.firstLineIndentMm,
    hanging: metrics.leftMarginMm + preview.leftIndentMm,
    left: metrics.leftMarginMm + preview.leftIndentMm,
    right: metrics.pageWidthMm - metrics.rightMarginMm - preview.rightIndentMm
  };

  function updatePreview(marker: NotepadRulerMarker, clientX: number): void {
    const bounds = rulerRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) return;
    const positionMm = clamp(((clientX - bounds.left) / bounds.width) * metrics.pageWidthMm, 0, metrics.pageWidthMm);
    setPreview((value) => notepadRulerStateAtPosition(marker, positionMm, value, metrics));
  }

  function commit(value: NotepadRulerIndentState): void {
    onChange({
      firstLineIndentMm: value.firstLineIndentMm === 0 ? null : value.firstLineIndentMm,
      leftIndentMm: value.leftIndentMm === 0 ? null : value.leftIndentMm,
      rightIndentMm: value.rightIndentMm === 0 ? null : value.rightIndentMm
    });
  }

  function handlePointerDown(marker: NotepadRulerMarker, event: ReactPointerEvent<HTMLButtonElement>): void {
    if (disabled) return;
    event.preventDefault();
    onRememberSelection();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(marker);
    updatePreview(marker, event.clientX);
  }

  function handlePointerMove(marker: NotepadRulerMarker, event: ReactPointerEvent<HTMLButtonElement>): void {
    if (dragging !== marker) return;
    updatePreview(marker, event.clientX);
  }

  function handlePointerUp(marker: NotepadRulerMarker, event: ReactPointerEvent<HTMLButtonElement>): void {
    if (dragging !== marker) return;
    updatePreview(marker, event.clientX);
    const bounds = rulerRef.current?.getBoundingClientRect();
    const finalValue = bounds && bounds.width > 0
      ? notepadRulerStateAtPosition(
          marker,
          clamp(((event.clientX - bounds.left) / bounds.width) * metrics.pageWidthMm, 0, metrics.pageWidthMm),
          preview,
          metrics
        )
      : preview;
    setPreview(finalValue);
    setDragging(null);
    commit(finalValue);
  }

  function handleKeyDown(marker: NotepadRulerMarker, event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (disabled || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    onRememberSelection();
    const delta = event.key === "ArrowRight" ? 0.5 : -0.5;
    const value = notepadRulerStateAtPosition(marker, markerPositions[marker] + delta, preview, metrics);
    setPreview(value);
    commit(value);
  }

  function handleAddTabStop(event: ReactMouseEvent<HTMLDivElement>): void {
    if (disabled || (event.target as Element).closest(".notepad-ruler-marker")) return;
    const bounds = rulerRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) return;
    event.preventDefault();
    onRememberSelection();
    const positionMm = ((event.clientX - bounds.left) / bounds.width) * metrics.pageWidthMm;
    const nextPositionMm = notepadRulerTabStopAtPosition(positionMm, current.leftIndentMm, metrics);
    if (nextPositionMm === null) return;
    const next = [...(tabStops ?? []).filter((stop) => stop.positionMm !== nextPositionMm), {
      positionMm: nextPositionMm,
      alignment: tabStopAlignment,
      leader: tabStopLeader
    }].sort((left, right) => left.positionMm - right.positionMm);
    onChange({ tabStops: next });
  }

  function removeTabStop(positionMm: number): void {
    onRememberSelection();
    const next = (tabStops ?? []).filter((stop) => stop.positionMm !== positionMm);
    onChange({ tabStops: next.length ? next : null });
  }

  const markerIsMixed = (kind: NotepadRulerMarker): boolean => (
    kind === "right"
      ? rightIndentMixed
      : kind === "firstLine"
        ? leftIndentMixed || firstLineIndentMixed
        : leftIndentMixed || (kind === "hanging" && firstLineIndentMixed)
  );
  const marker = (kind: NotepadRulerMarker, label: string) => markerIsMixed(kind) ? null : (
    <button
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuemax={metrics.pageWidthMm}
      aria-valuemin={0}
      aria-valuenow={roundRulerMm(markerPositions[kind])}
      className={`notepad-ruler-marker is-${kind}${dragging === kind ? " is-dragging" : ""}`}
      data-mm={roundRulerMm(markerPositions[kind])}
      disabled={disabled}
      key={kind}
      role="slider"
      style={{ left: `${String((markerPositions[kind] / metrics.pageWidthMm) * 100)}%` }}
      title={`${label}: ${String(roundRulerMm(markerPositions[kind] - metrics.leftMarginMm))} mm`}
      type="button"
      onFocus={onRememberSelection}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => handleKeyDown(kind, event)}
      onPointerCancel={(event) => handlePointerUp(kind, event)}
      onPointerDown={(event) => handlePointerDown(kind, event)}
      onPointerMove={(event) => handlePointerMove(kind, event)}
      onPointerUp={(event) => handlePointerUp(kind, event)}
    />
  );

  return (
    <div
      aria-label={labels.ruler}
      className={`notepad-ruler${disabled ? " is-disabled" : ""}`}
      ref={rulerRef}
      role="group"
      title={labels.addTabStop}
      onClick={handleAddTabStop}
    >
      <span
        aria-hidden="true"
        className="notepad-ruler-margin is-left"
        style={{ width: `${String((metrics.leftMarginMm / metrics.pageWidthMm) * 100)}%` }}
      />
      <span
        aria-hidden="true"
        className="notepad-ruler-scale"
        style={{
          left: `${String((metrics.leftMarginMm / metrics.pageWidthMm) * 100)}%`,
          right: `${String((metrics.rightMarginMm / metrics.pageWidthMm) * 100)}%`
        }}
      />
      <span
        aria-hidden="true"
        className="notepad-ruler-margin is-right"
        style={{ width: `${String((metrics.rightMarginMm / metrics.pageWidthMm) * 100)}%` }}
      />
      {marker("firstLine", labels.firstLine)}
      {marker("hanging", labels.hanging)}
      {marker("left", labels.left)}
      {marker("right", labels.right)}
      {(tabStops ?? []).map((stop) => {
        const absolutePositionMm = metrics.leftMarginMm + current.leftIndentMm + stop.positionMm;
        return (
          <button
            aria-label={`${labels.removeTabStop}: ${String(stop.positionMm)} mm`}
            className={`notepad-ruler-marker is-tab-stop is-tab-${stop.alignment} has-leader-${stop.leader}`}
            data-tab-alignment={stop.alignment}
            data-tab-leader={stop.leader}
            disabled={disabled}
            key={stop.positionMm}
            style={{ left: `${String((absolutePositionMm / metrics.pageWidthMm) * 100)}%` }}
            title={`${labels.removeTabStop}: ${String(stop.positionMm)} mm`}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              removeTabStop(stop.positionMm);
            }}
            onFocus={onRememberSelection}
          />
        );
      })}
    </div>
  );
}

export function notepadRulerTabStopAtPosition(
  absolutePositionMm: number,
  leftIndentMm: number,
  metrics: NotepadRulerMetrics
): number | null {
  const relativePositionMm = roundRulerMm(absolutePositionMm - metrics.leftMarginMm - leftIndentMm);
  const maximumMm = metrics.contentWidthMm - leftIndentMm - 0.5;
  return relativePositionMm >= 0.5 && relativePositionMm <= maximumMm ? relativePositionMm : null;
}

export function notepadRulerStateAtPosition(
  marker: NotepadRulerMarker,
  positionMm: number,
  current: NotepadRulerIndentState,
  metrics: NotepadRulerMetrics
): NotepadRulerIndentState {
  const minimumLineWidthMm = 5;
  const contentRightMm = metrics.pageWidthMm - metrics.rightMarginMm;
  const firstLineAbsoluteMm = current.leftIndentMm + current.firstLineIndentMm;
  if (marker === "firstLine") {
    const maximum = Math.min(100, metrics.contentWidthMm - current.leftIndentMm - current.rightIndentMm - minimumLineWidthMm);
    return {
      ...current,
      firstLineIndentMm: roundRulerMm(clamp(positionMm - metrics.leftMarginMm - current.leftIndentMm, -Math.min(50, current.leftIndentMm), maximum))
    };
  }
  if (marker === "hanging") {
    const nextLeft = roundRulerMm(clamp(
      positionMm - metrics.leftMarginMm,
      Math.max(0, firstLineAbsoluteMm - 100),
      Math.min(100, metrics.contentWidthMm - current.rightIndentMm - minimumLineWidthMm)
    ));
    return {
      ...current,
      firstLineIndentMm: roundRulerMm(clamp(firstLineAbsoluteMm - nextLeft, -50, 100)),
      leftIndentMm: nextLeft
    };
  }
  if (marker === "left") {
    const minimum = current.firstLineIndentMm < 0 ? -current.firstLineIndentMm : 0;
    const maximum = Math.min(
      100,
      metrics.contentWidthMm - current.rightIndentMm - Math.max(0, current.firstLineIndentMm) - minimumLineWidthMm
    );
    return { ...current, leftIndentMm: roundRulerMm(clamp(positionMm - metrics.leftMarginMm, minimum, maximum)) };
  }
  const maximum = Math.min(
    100,
    metrics.contentWidthMm - current.leftIndentMm - Math.max(0, current.firstLineIndentMm) - minimumLineWidthMm
  );
  return { ...current, rightIndentMm: roundRulerMm(clamp(contentRightMm - positionMm, 0, maximum)) };
}

function roundRulerMm(value: number): number {
  return Math.round(value * 2) / 2;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
