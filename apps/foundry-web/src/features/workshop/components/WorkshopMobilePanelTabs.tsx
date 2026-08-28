import { Button, Menu, MenuItem, Popover, type IconName } from "@blueprintjs/core";
import { useEffect, useState } from "react";

export type WorkshopMobilePanelItem = {
  id: string;
  icon: IconName;
  label: string;
};

const PRIMARY_PANEL_IDS = new Set(["apps", "pages", "layers"]);

export function WorkshopMobilePanelTabs({
  activePanel,
  items,
  moreLabel,
  onPanelChange,
}: {
  activePanel: string;
  items: ReadonlyArray<WorkshopMobilePanelItem>;
  moreLabel: string;
  onPanelChange: (panel: string) => void;
}): JSX.Element {
  const [moreOpen, setMoreOpen] = useState(false);
  const primaryItems = items.filter((item) => PRIMARY_PANEL_IDS.has(item.id));
  const secondaryItems = items.filter((item) => !PRIMARY_PANEL_IDS.has(item.id));
  const secondaryActive = secondaryItems.some((item) => item.id === activePanel);

  useEffect(() => {
    setMoreOpen(false);
  }, [activePanel]);

  const moreMenu = (
    <Menu aria-label={moreLabel}>
      {secondaryItems.map((item) => (
        <MenuItem
          active={item.id === activePanel}
          icon={item.icon}
          key={item.id}
          onClick={() => onPanelChange(item.id)}
          text={item.label}
        />
      ))}
    </Menu>
  );

  return (
    <nav aria-label={moreLabel} className="workshop-mobile-panel-tabs">
      {primaryItems.map((item) => (
        <Button
          active={item.id === activePanel}
          aria-current={item.id === activePanel ? "page" : undefined}
          key={item.id}
          icon={item.icon}
          minimal
          small
          text={item.label}
          title={item.label}
          onClick={() => onPanelChange(item.id)}
        />
      ))}
      <Popover
        content={moreMenu}
        isOpen={moreOpen}
        placement="bottom-end"
        onInteraction={setMoreOpen}
      >
        <Button
          active={secondaryActive}
          aria-current={secondaryActive ? "page" : undefined}
          aria-expanded={moreOpen}
          aria-haspopup="menu"
          className="workshop-mobile-panel-more"
          icon="more"
          minimal
          small
          text={moreLabel}
          title={moreLabel}
        />
      </Popover>
    </nav>
  );
}
