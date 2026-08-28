import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

const RESIZE_KEYBOARD_STEP = 16;
export const MACHINERY_INSPECTOR_DEFAULT_WIDTH = 360;
export const MACHINERY_INSPECTOR_MINIMUM_WIDTH = 300;
export const MACHINERY_INSPECTOR_MAXIMUM_WIDTH = 560;

export function MachineryInspectorResizeHandle({
  label,
  maximumWidth,
  minimumWidth,
  onResize,
  onReset,
  width,
}: {
  label: string;
  maximumWidth: number;
  minimumWidth: number;
  onResize: (width: number) => void;
  onReset: () => void;
  width: number;
}) {
  const gestureRef = useRef<{
    pointerId: number;
    startWidth: number;
    startX: number;
  } | null>(null);
  const [resizing, setResizing] = useState(false);

  function beginResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    gestureRef.current = {
      pointerId: event.pointerId,
      startWidth: width,
      startX: event.clientX,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setResizing(true);
  }

  function continueResize(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    onResize(clampWidth(
      gesture.startWidth + gesture.startX - event.clientX,
      minimumWidth,
      maximumWidth,
    ));
    event.preventDefault();
  }

  function finishResize(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
  }

  function resizeWithKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    const nextWidth = event.key === "ArrowLeft"
      ? width + RESIZE_KEYBOARD_STEP
      : event.key === "ArrowRight"
        ? width - RESIZE_KEYBOARD_STEP
        : event.key === "Home"
          ? minimumWidth
          : event.key === "End"
            ? maximumWidth
            : null;
    if (nextWidth === null) return;
    event.preventDefault();
    onResize(clampWidth(nextWidth, minimumWidth, maximumWidth));
  }

  return (
    <div
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={maximumWidth}
      aria-valuemin={minimumWidth}
      aria-valuenow={Math.round(width)}
      className={`machinery-inspector-resize-handle ${resizing ? "is-resizing" : ""}`}
      onDoubleClick={onReset}
      onKeyDown={resizeWithKeyboard}
      onPointerCancel={finishResize}
      onPointerDown={beginResize}
      onPointerMove={continueResize}
      onPointerUp={finishResize}
      role="separator"
      tabIndex={0}
      title={label}
    />
  );
}

function clampWidth(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function machineryInspectorMaximumWidth(
  viewportWidth: number,
  analysisPanelVisible: boolean,
): number {
  if (viewportWidth <= 1320 || (analysisPanelVisible && viewportWidth <= 1760)) {
    return Math.max(240, Math.min(
      MACHINERY_INSPECTOR_MAXIMUM_WIDTH,
      viewportWidth - 48,
    ));
  }
  const reservedWidth = 220 + 620 + (analysisPanelVisible ? 330 : 0);
  return Math.max(MACHINERY_INSPECTOR_MINIMUM_WIDTH, Math.min(
    MACHINERY_INSPECTOR_MAXIMUM_WIDTH,
    viewportWidth - reservedWidth,
  ));
}
