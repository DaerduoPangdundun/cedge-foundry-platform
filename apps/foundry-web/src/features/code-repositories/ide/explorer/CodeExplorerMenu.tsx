import { Icon } from "@blueprintjs/core";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type ExplorerMenuAction = { id: string; label: string; icon: string; run: () => void; danger?: boolean };

export function CodeExplorerMenu({ anchor, x, y, actions, onClose, className = "code-tree-context-menu" }: {
  anchor: HTMLElement; x: number; y: number; actions: ExplorerMenuAction[]; onClose: () => void; className?: string;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const element = menu.current!;
    const box = element.getBoundingClientRect();
    setPosition({ left: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)) });
    element.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: PointerEvent) => { if (!element.contains(event.target as Node)) onClose(); };
    const dismiss = () => onClose();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", dismiss);
    return () => { document.removeEventListener("pointerdown", outside, true); window.removeEventListener("resize", dismiss); };
  }, [anchor, x, y, onClose]);
  return createPortal(<div ref={menu} className={className} role="menu" style={position}
    onKeyDown={event => {
      if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); onClose(); anchor.focus(); return; }
      const buttons = [...menu.current!.querySelectorAll<HTMLButtonElement>("button")];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    }}>
    {actions.map(action => <button key={action.id} role="menuitem" className={action.danger ? "danger" : undefined}
      type="button" onClick={() => { onClose(); anchor.focus(); action.run(); }}>
      <Icon icon={action.icon as never} />{action.label}
    </button>)}
  </div>, anchor.closest(".code-app") ?? document.body);
}
