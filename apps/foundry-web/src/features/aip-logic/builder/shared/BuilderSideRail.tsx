import { Button } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export type BuilderSideRailItem = "config" | "preview" | "bulkTest" | "evals" | "runs" | "versions" | "usage";

export function BuilderSideRail({
  activeItem,
  initial,
  onSelect
}: {
  activeItem?: BuilderSideRailItem;
  initial: boolean;
  onSelect?: (item: BuilderSideRailItem) => void;
}) {
  const i18n = useI18n();
  const items = [
    { id: "config" as const, icon: "settings", label: i18n.t("logic.railConfig") },
    { id: "preview" as const, icon: "play", label: i18n.t("logic.railPreview"), active: initial },
    { id: "bulkTest" as const, icon: "briefcase", label: i18n.t("logic.railBulkTest") },
    { id: "evals" as const, icon: "lab-test", label: i18n.t("logic.railEvals") },
    { id: "runs" as const, icon: "history", label: i18n.t("logic.railRuns") },
    { id: "versions" as const, icon: "git-branch", label: i18n.t("logic.railVersions") },
    { id: "usage" as const, icon: "diagram-tree", label: i18n.t("logic.railUsage") }
  ];
  return (
    <nav className="logic-builder-side-rail" aria-label={i18n.t("logic.runTools")}>
      {items.map((item) => (
        <Button
          active={activeItem ? activeItem === item.id : item.active}
          aria-label={item.label}
          disabled={initial && item.id === "versions"}
          icon={item.icon as never}
          key={item.label}
          minimal
          onClick={() => onSelect?.(item.id)}
          title={item.label}
        >
          <span className="logic-builder-rail-label">{item.label}</span>
        </Button>
      ))}
    </nav>
  );
}
