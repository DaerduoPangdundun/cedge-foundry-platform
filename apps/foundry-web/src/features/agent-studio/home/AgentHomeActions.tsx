import { Button, Dialog, InputGroup, Menu, MenuItem, Popover } from "@blueprintjs/core";
import { useState } from "react";
import type { PlatformAgentDeleteResponse, PlatformAgentDraftResponse } from "#shared/agents";
import { apiDelete, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type { AgentHomeRow } from "../model/types";

export function AgentHomeActions({ row, onChanged, onOpen }: { row: AgentHomeRow; onChanged?: () => void; onOpen?: () => void }) {
  const i18n = useI18n();
  const [mode, setMode] = useState<"rename" | "info" | "delete" | null>(null);
  const [name, setName] = useState(row.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function rename() {
    if (!name.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const query = new URLSearchParams({ projectId: row.projectId, resourceId: row.resourceId, resourceType: row.resourceType });
      await apiPost<PlatformAgentDraftResponse>(`/api/agents/${encodeURIComponent(row.agentId)}/draft?${query}`, { name: name.trim() });
      setMode(null); onChanged?.();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  async function deleteAgent() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const query = new URLSearchParams({ projectId: row.projectId, resourceId: row.resourceId, resourceType: row.resourceType });
      await apiDelete<PlatformAgentDeleteResponse>(`/api/agents/${encodeURIComponent(row.agentId)}/draft?${query}`, {});
      setMode(null); onChanged?.();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="repository-row-actions project-row-actions" onClick={event => event.stopPropagation()}>
      <Popover placement="bottom-end" content={<Menu>
        <MenuItem icon="document-open" text={i18n.t("files.openFileItem")} onClick={onOpen} disabled={!onOpen} />
        <MenuItem icon="edit" text={i18n.t("resourceManagement.rename")} onClick={() => { setName(row.title); setError(""); setMode("rename"); }} />
        <MenuItem icon="info-sign" text={i18n.t("agentStudio.openDetailsPanel")} onClick={() => { setError(""); setMode("info"); }} />
        <MenuItem icon="id-number" text={i18n.t("files.copyRid")} onClick={() => {
          void navigator.clipboard.writeText(row.resourceId).catch(reason => { setError(String(reason)); setMode("info"); });
        }} />
        <MenuItem icon="trash" intent="danger" text={i18n.t("common.delete")} onClick={() => { setError(""); setMode("delete"); }} />
      </Menu>}>
        <Button minimal small rightIcon="caret-down" aria-label={i18n.t("files.actions")} text={i18n.t("files.actions")} />
      </Popover>
    </div>
    <Dialog isOpen={mode !== null} onClose={() => { if (!busy) setMode(null); }}
      title={i18n.t(mode === "rename" ? "resourceManagement.renameTitle" : mode === "delete" ? "common.delete" : "agentStudio.openDetailsPanel")}
      canEscapeKeyClose={!busy} canOutsideClickClose={!busy}>
      <div className="agent-studio-home__action-dialog">
        {mode === "rename" ? <InputGroup aria-label={i18n.t("resourceManagement.rename")} value={name} disabled={busy}
          onChange={event => setName(event.currentTarget.value)} /> :
          mode === "delete" ? <p>{i18n.t("files.deleteProjectResourceConfirm", { name: row.title })}</p> :
          <dl>{Object.entries({ "Agent ID": row.agentId, "Project ID": row.projectId, "Resource ID": row.resourceId, "Resource type": row.resourceType, Status: row.status ?? "" }).map(([key, value]) =>
            <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
        {error ? <p role="alert">{error}</p> : null}
        {mode === "rename" ? <Button intent="primary" loading={busy} disabled={!name.trim()} onClick={() => void rename()} text={i18n.t("common.save")} /> : null}
        {mode === "delete" ? <Button intent="danger" loading={busy} onClick={() => void deleteAgent()} text={i18n.t("common.delete")} /> : null}
      </div>
    </Dialog>
  </>;
}
