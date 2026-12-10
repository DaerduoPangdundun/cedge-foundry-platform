import { AnchorButton, Button, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useMemo, useRef } from "react";
import { useProductContextActions, useProductContextCrumb, useProductContextMenu } from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { CodeResourceWorkspaceChrome as Chrome } from "./CodeResourceWorkspaceAdapter";

export function CodeResourceWorkspaceChrome({ adapter }: { adapter: Chrome }) {
  const i18n = useI18n();
  const current = useRef(adapter);
  current.current = adapter;
  const crumb = useMemo(() => <strong className="code-repository-crumb" title={adapter.title}>{adapter.title}</strong>,
  [adapter.title]);
  const menu = useMemo(() => <div className="code-resource-context-menu"><Popover content={<Menu>
    <MenuItem text={i18n.t("code.tab.settings")} icon="cog" onClick={() => current.current.onSettingsChange(true)} />
  </Menu>} placement="bottom-start"><Button minimal rightIcon="caret-down" small text={i18n.t("workshop.menu.file")} /></Popover>
    <span className="code-resource-context-status"><Tag minimal>{adapter.resourceLabel}</Tag><Tag minimal>{adapter.versionLabel}</Tag></span>
  </div>, [i18n, adapter.resourceLabel, adapter.versionLabel]);
  const actions = useMemo(() => <div className="code-repository-context-actions"><div className="code-run-actions">
    <Button minimal small icon="floppy-disk" disabled={!adapter.ready || !adapter.dirty || adapter.busy}
      loading={adapter.busy} onClick={() => current.current.onSave()}>{adapter.saveLabel}</Button>
    <Button small intent="primary" icon="build" disabled={!adapter.ready || adapter.busy}
      onClick={() => current.current.onPublish()}>{adapter.publishLabel}</Button>
    {adapter.previewPath ? <AnchorButton minimal small icon="play" disabled={adapter.busy}
      href={adapter.previewPath} target="_blank" rel="noopener noreferrer">{adapter.previewLabel}</AnchorButton> : null}
  </div></div>, [adapter.ready, adapter.dirty, adapter.busy, adapter.saveLabel, adapter.publishLabel, adapter.previewPath, adapter.previewLabel]);
  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);
  return <nav className="code-workspace-tabs" aria-label={i18n.t("code.tabsAria")}>
    <button className={!adapter.settingsOpen ? "active" : ""} onClick={() => adapter.onSettingsChange(false)} type="button">
      <Icon icon="code" /> {i18n.t("code.tab.code")}</button>
    <button className={adapter.settingsOpen ? "active" : ""} onClick={() => adapter.onSettingsChange(true)} type="button">
      {i18n.t("code.tab.settings")}</button>
  </nav>;
}
