import { Button, Icon, Popover } from "@blueprintjs/core";
import { useState } from "react";
import type { SqlStudioHistoryItem } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";

export type SqlStudioStatusFilter = SqlStudioHistoryItem["status"];

function statusFilterOptions(i18n: ReturnType<typeof useI18n>): Array<{
  id: SqlStudioStatusFilter;
  label: string;
  icon: "tick-circle" | "cross" | "time";
}> {
  return [
    { id: "succeeded", label: i18n.t("sqlStudio.history.succeeded"), icon: "tick-circle" },
    { id: "failed", label: i18n.t("sqlStudio.history.failed"), icon: "cross" },
    { id: "running", label: i18n.t("sqlStudio.history.running"), icon: "time" }
  ];
}

function StatusFilterMenu({
  selected,
  onToggle
}: {
  selected: Set<SqlStudioStatusFilter>;
  onToggle: (status: SqlStudioStatusFilter) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="sql-studio-status-filter-menu" role="menu">
      {statusFilterOptions(i18n).map((item) => (
        <button
          aria-checked={selected.has(item.id)}
          key={item.id}
          role="menuitemcheckbox"
          type="button"
          onClick={() => onToggle(item.id)}
        >
          <Icon icon={selected.has(item.id) ? "tick" : "blank"} />
          <Icon icon={item.icon} />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

export function StatusFilterButton({
  label,
  selected,
  variant = "button",
  onChange
}: {
  label: string;
  selected: Set<SqlStudioStatusFilter>;
  variant?: "button" | "blueprint";
  onChange: (selected: Set<SqlStudioStatusFilter>) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  function toggleStatus(status: SqlStudioStatusFilter) {
    const next = new Set(selected);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    onChange(next);
  }

  const count = selected.size;
  const content = <StatusFilterMenu selected={selected} onToggle={toggleStatus} />;
  const countBadge = count ? <span className="sql-studio-filter-count">{count}</span> : null;

  return (
    <Popover content={content} isOpen={menuOpen} placement="bottom-start">
      {variant === "blueprint" ? (
        <Button icon="filter" rightIcon={count ? "tick" : undefined} small onClick={() => setMenuOpen((open) => !open)}>
          {label}
        </Button>
      ) : (
        <button type="button" onClick={() => setMenuOpen((open) => !open)}>
          <Icon icon="filter" /> {label}
          {countBadge}
        </button>
      )}
    </Popover>
  );
}
