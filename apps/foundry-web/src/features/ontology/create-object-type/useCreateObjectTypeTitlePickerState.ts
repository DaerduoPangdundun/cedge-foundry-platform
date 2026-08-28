import { useEffect, useMemo, useRef, useState } from "react";
import type { CreateObjectTypeProperty } from "../../../shared/types";

export type TitlePickerPosition = {
  height: number;
  left: number;
  top: number;
  width: number;
};

type UseCreateObjectTypeTitlePickerStateArgs = {
  onTitlePropertyIdChange: (propertyId: string) => void;
  propertyOptions: CreateObjectTypeProperty[];
  selectedTitleProperty?: CreateObjectTypeProperty;
  titlePropertyId: string;
};

export function useCreateObjectTypeTitlePickerState({
  onTitlePropertyIdChange,
  propertyOptions,
  selectedTitleProperty,
  titlePropertyId
}: UseCreateObjectTypeTitlePickerStateArgs) {
  const titlePickerRef = useRef<HTMLDivElement>(null);
  const titlePickerMenuRef = useRef<HTMLDivElement>(null);
  const titleTriggerRef = useRef<HTMLButtonElement>(null);
  const [titlePickerOpen, setTitlePickerOpen] = useState(false);
  const [titlePickerPosition, setTitlePickerPosition] = useState<TitlePickerPosition | null>(null);
  const [titlePropertyQuery, setTitlePropertyQuery] = useState("");
  const [titlePreviewPropertyId, setTitlePreviewPropertyId] = useState("");

  const titlePropertyOptions = useMemo(() => {
    const query = titlePropertyQuery.trim().toLowerCase();
    if (!query) return propertyOptions;
    return propertyOptions.filter((property) => {
      const label = property.label ?? property.id;
      return [property.id, label, property.type].join(" ").toLowerCase().includes(query);
    });
  }, [propertyOptions, titlePropertyQuery]);

  const previewTitleProperty =
    propertyOptions.find((property) => property.id === titlePreviewPropertyId) ??
    selectedTitleProperty ??
    titlePropertyOptions[0];

  useEffect(() => {
    if (!titlePickerOpen) {
      setTitlePickerPosition(null);
      return undefined;
    }
    updateTitlePickerPosition();
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (titlePickerRef.current?.contains(target) || titlePickerMenuRef.current?.contains(target)) return;
      setTitlePickerOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setTitlePickerOpen(false);
    }
    function handleLayoutChange() {
      updateTitlePickerPosition();
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleLayoutChange);
    window.addEventListener("scroll", handleLayoutChange, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleLayoutChange);
      window.removeEventListener("scroll", handleLayoutChange, true);
    };
  }, [titlePickerOpen]);

  function resetTitlePicker() {
    setTitlePickerOpen(false);
    setTitlePickerPosition(null);
    setTitlePropertyQuery("");
    setTitlePreviewPropertyId("");
  }

  function updateTitlePickerPosition() {
    const trigger = titleTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 16;
    const preferredHeight = 250;
    const preferredWidth = 560;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const boundary = trigger.closest(".object-wizard-dialog")?.getBoundingClientRect();
    const minBoundaryLeft = boundary ? boundary.left + 12 : viewportPadding;
    const maxBoundaryRight = boundary ? boundary.right - 12 : viewportWidth - viewportPadding;
    const maxAllowedWidth = Math.max(rect.width, Math.min(viewportWidth - viewportPadding * 2, maxBoundaryRight - minBoundaryLeft));
    const width = Math.min(Math.max(rect.width, preferredWidth), maxAllowedWidth);
    const minLeft = Math.max(viewportPadding, minBoundaryLeft);
    const maxLeft = Math.max(minLeft, Math.min(viewportWidth - width - viewportPadding, maxBoundaryRight - width));
    const left = Math.round(Math.min(Math.max(rect.right - width, minLeft), maxLeft));
    const minBoundaryTop = boundary ? boundary.top + 8 : viewportPadding;
    const maxBoundaryBottom = boundary ? boundary.bottom - 8 : viewportHeight - viewportPadding;
    const availableBelow = Math.min(viewportHeight - viewportPadding, maxBoundaryBottom) - rect.bottom;
    const availableAbove = rect.top - Math.max(viewportPadding, minBoundaryTop);
    const openAbove = availableBelow < preferredHeight && availableAbove > availableBelow;
    const availableHeight = Math.max(160, (openAbove ? availableAbove : availableBelow) - 4);
    const height = Math.round(Math.min(preferredHeight, availableHeight));
    const top = Math.round(openAbove ? rect.top - height - 4 : rect.bottom + 4);
    setTitlePickerPosition({ height, left, top, width: Math.round(width) });
  }

  function openTitlePicker() {
    setTitlePropertyQuery("");
    setTitlePreviewPropertyId(titlePropertyId);
    updateTitlePickerPosition();
    setTitlePickerOpen((current) => !current);
  }

  function selectTitleProperty(propertyId: string) {
    onTitlePropertyIdChange(propertyId);
    setTitlePreviewPropertyId(propertyId);
    setTitlePickerOpen(false);
  }

  function updateTitlePropertyQuery(query: string) {
    setTitlePropertyQuery(query);
    setTitlePreviewPropertyId("");
  }

  return {
    previewTitleProperty,
    titlePickerMenuRef,
    titlePickerOpen,
    titlePickerPosition,
    titlePickerRef,
    titlePreviewPropertyId,
    titlePropertyOptions,
    titlePropertyQuery,
    titleTriggerRef,
    openTitlePicker,
    resetTitlePicker,
    selectTitleProperty,
    setTitlePreviewPropertyId,
    updateTitlePropertyQuery
  };
}
