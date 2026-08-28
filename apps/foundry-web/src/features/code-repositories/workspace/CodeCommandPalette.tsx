import { Icon } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";

export type CodeCommand = {
  id: string;
  icon: string;
  label: string;
  run: () => void;
};

type CodeCommandPaletteProps = {
  commands: CodeCommand[];
  placeholder: string;
  title: string;
};

export function CodeCommandPalette({ commands, placeholder, title }: CodeCommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const filteredCommands = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return commands;
    return commands.filter((command) => command.label.toLocaleLowerCase().includes(normalized));
  }, [commands, query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "F1" || (event.ctrlKey && event.shiftKey && event.key.toLocaleLowerCase() === "p")) {
        event.preventDefault();
        setQuery("");
        setActiveIndex(0);
        setOpen(true);
        return;
      }
      if (!open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (activeIndex < filteredCommands.length) return;
    setActiveIndex(Math.max(0, filteredCommands.length - 1));
  }, [activeIndex, filteredCommands.length]);

  function run(command: CodeCommand | undefined) {
    if (!command) return;
    setOpen(false);
    command.run();
  }

  if (!open) return null;
  return (
    <div className="code-command-palette-backdrop" onMouseDown={() => setOpen(false)}>
      <section
        aria-label={title}
        aria-modal="true"
        className="code-command-palette"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <label>
          <Icon icon="search" />
          <input
            autoFocus
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((current) => Math.min(filteredCommands.length - 1, current + 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((current) => Math.max(0, current - 1));
              }
              if (event.key === "Enter") {
                event.preventDefault();
                run(filteredCommands[activeIndex]);
              }
            }}
            placeholder={placeholder}
            type="search"
            value={query}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="code-command-palette-list" role="listbox">
          {filteredCommands.map((command, index) => (
            <button
              aria-selected={index === activeIndex}
              className={index === activeIndex ? "active" : ""}
              key={command.id}
              onClick={() => run(command)}
              onMouseEnter={() => setActiveIndex(index)}
              role="option"
              type="button"
            >
              <Icon icon={command.icon as never} />
              <span>{command.label}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
