import { Button } from "@blueprintjs/core";
import { useRef, type KeyboardEvent } from "react";

export function WorkshopRuntimePageTabs({
  activePageId,
  label,
  onPageIdChange,
  pages,
}: {
  activePageId?: string;
  label: string;
  onPageIdChange: (pageId: string) => void;
  pages: ReadonlyArray<{ id: string; title: string }>;
}): JSX.Element {
  const pageTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const activeId = pages.some((page) => page.id === activePageId) ? activePageId : pages[0]?.id;

  function focusPageTab(nextPageId: string): void {
    onPageIdChange(nextPageId);
    window.requestAnimationFrame(() => pageTabRefs.current.get(nextPageId)?.focus());
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentPageId: string): void {
    const currentIndex = pages.findIndex((page) => page.id === currentPageId);
    if (currentIndex < 0 || pages.length < 2) return;
    const nextIndex = event.key === "ArrowRight" || event.key === "ArrowDown"
      ? (currentIndex + 1) % pages.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? (currentIndex - 1 + pages.length) % pages.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? pages.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    focusPageTab(pages[nextIndex].id);
  }

  return <div aria-label={label} className="workshop-native-canonical__page-bar" role="tablist">
    {pages.map((page) => (
      <Button
        active={page.id === activeId}
        aria-controls={`workshop-runtime-page-panel-${page.id}`}
        aria-current={page.id === activeId ? "page" : undefined}
        aria-selected={page.id === activeId}
        id={`workshop-runtime-page-tab-${page.id}`}
        key={page.id}
        onClick={() => onPageIdChange(page.id)}
        onKeyDown={(event) => handleKeyDown(event, page.id)}
        ref={(element) => {
          if (element) pageTabRefs.current.set(page.id, element);
          else pageTabRefs.current.delete(page.id);
        }}
        role="tab"
        tabIndex={page.id === activeId ? 0 : -1}
        text={page.title}
      />
    ))}
  </div>;
}
