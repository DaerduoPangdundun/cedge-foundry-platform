import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Callout, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord } from "../../../shared/types";
import { projectDisplayName } from "../../../shared/project-records";
import { freeApplicationEditorPath } from "../../free-application/editor/freeApplicationStarter";
import { createCodeFreeApplication } from "./codeFreeApplicationClient";
import "./CodeFreeApplicationManager.css";

export function CodeFreeApplicationManager({ i18n, projectContext, createOpen, onCreateClose }: {
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  createOpen: boolean;
  onCreateClose: () => void;
}) {
  const projectId = projectContext?.kind === "project" ? projectContext.id : "";
  const currentProject = useRef(projectId);
  currentProject.current = projectId;
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState(""), [description, setDescription] = useState("");
  const readOnly = projectContext?.role === "viewer";

  useEffect(() => { setTitle(""); setDescription(""); setError(""); }, [projectId]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectId || !title.trim() || creating || readOnly) return;
    const requestedProject = projectId;
    setCreating(true); setError("");
    try {
      const resource = await createCodeFreeApplication({ projectId: requestedProject, title, description });
      if (currentProject.current === requestedProject) {
        onCreateClose();
        window.location.assign(freeApplicationEditorPath(resource.projectId, resource.resourceId));
      }
    } catch (err) {
      if (currentProject.current === requestedProject) setError(err instanceof Error ? err.message : i18n.t("code.freeApplication.createFailed"));
    } finally { setCreating(false); }
  }

  if (!createOpen) return null;

  return <section className="code-free-applications" aria-labelledby="code-free-applications-title">
    <header className="code-free-applications__header">
      <div><h2 id="code-free-applications-title"><Icon icon="application" />{i18n.t("code.freeApplication.title")}</h2><p>{i18n.t("code.freeApplication.summary")}</p></div>
      <Button minimal icon="arrow-left" disabled={creating} onClick={onCreateClose}>{i18n.t("common.back")}</Button>
    </header>
    {projectId ? <p className="code-free-applications__scope">{i18n.t("code.freeApplication.projectScope", { project: projectDisplayName(projectContext, projectId) })}</p> : null}
    {!projectId ? <p className="code-free-applications__empty">{i18n.t("code.freeApplication.selectProject")}</p> : null}
    {readOnly ? <p className="code-free-applications__scope">{i18n.t("code.freeApplication.readOnly")}</p> : null}
    {error ? <Callout intent="danger" role="alert">{error}</Callout> : null}
    {projectId ? <form className="code-free-applications__create" onSubmit={event => void create(event)}>
      <label>{i18n.t("code.freeApplication.name")}<input autoFocus value={title} maxLength={120} required disabled={creating || readOnly} onChange={event => setTitle(event.target.value)} /></label>
      <label>{i18n.t("code.freeApplication.description")}<textarea value={description} rows={2} disabled={creating || readOnly} onChange={event => setDescription(event.target.value)} /></label>
      <p>{i18n.t("code.freeApplication.createHelp")}</p>
      <div><Button disabled={creating} onClick={onCreateClose}>{i18n.t("common.cancel")}</Button><Button type="submit" intent="primary" loading={creating} disabled={!title.trim() || readOnly}>{i18n.t("code.freeApplication.createAndEdit")}</Button></div>
    </form> : null}
  </section>;
}
