import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import { Button, ButtonGroup, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, Icon, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  archiveDeveloperApplication,
  createDeveloperApplication,
  createDeveloperApplicationAuthorizationClient
} from "../developerConsoleClient";
import { formatDate, hasValidRedirectUri } from "../DeveloperConsoleModel";

export function DeveloperConsoleOAuthClients({ applications, projects, onCreated, onOpen }: {
  applications: DeveloperApplicationRecord[];
  projects: PlatformProjectRecord[];
  onCreated: (application: DeveloperApplicationRecord) => void;
  onOpen: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [view, setView] = useState<"recents" | "all">("all");
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.projectId ?? "");
  const [redirectUri, setRedirectUri] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return applications.filter((application) => application.status !== "archived" && (!needle || `${application.displayName} ${application.description} ${application.projectId}`.toLocaleLowerCase().includes(needle)));
  }, [applications, query]);

  async function createOauthClient() {
    setCreating(true);
    setError(null);
    let application: DeveloperApplicationRecord | null = null;
    try {
      application = await createDeveloperApplication({
        applicationType: "client",
        legacyOauthClient: true,
        projectId,
        displayName: displayName.trim(),
        description: "",
        authorizationProfile: {
          mode: "user_delegated",
          restrictionMode: "unrestricted",
          redirectUris: [redirectUri.trim()],
          corsOrigins: []
        }
      });
      await createDeveloperApplicationAuthorizationClient(application, { displayName: application.displayName, redirectUris: [redirectUri.trim()] });
      setDialogOpen(false);
      setDisplayName("");
      setRedirectUri("");
      onCreated(application);
    } catch (reason) {
      if (application) await archiveDeveloperApplication(application).catch(() => undefined);
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="developer-console-oauth-clients" aria-labelledby="developer-console-oauth-clients-title">
      <div className="developer-console-oauth-clients__heading"><div><h2 id="developer-console-oauth-clients-title">{i18n.t("developerConsole.oauthClients")}</h2><Tag minimal icon="help">{i18n.t("developerConsole.oauthClientsLegacy")}</Tag></div><InputGroup aria-label={i18n.t("developerConsole.searchClients")} leftIcon="search" onChange={(event) => setQuery(event.currentTarget.value)} placeholder={i18n.t("developerConsole.searchClients")} value={query} /></div>
      <div className="developer-console-oauth-clients__toolbar"><span>{i18n.t("developerConsole.view")}</span><ButtonGroup minimal><Button active={view === "recents"} onClick={() => setView("recents")} text={i18n.t("developerConsole.recentsCount", { count: applications.length })} /><Button active={view === "all"} onClick={() => setView("all")} text={i18n.t("developerConsole.allCount", { count: applications.length })} /></ButtonGroup><Button icon="plus" onClick={() => { setProjectId(projectId || projects[0]?.projectId || ""); setDialogOpen(true); }} text={i18n.t("developerConsole.newOauthClient")} /></div>
      <div className="developer-console-oauth-clients__table" role="table">
        <div role="row"><span>{i18n.t("developerConsole.client")}</span><span>{i18n.t("developerConsole.creator")}</span><span>{i18n.t("developerConsole.lastEdited")}</span></div>
        {visible.length ? visible.map((application) => <Button alignText="left" className="developer-console-oauth-clients__row" fill key={application.applicationId} minimal onClick={() => onOpen(application)} role="row"><span><Icon icon="application" /><span><strong>{application.displayName}</strong><small>{application.description || i18n.t("developerConsole.noDescription")}</small></span></span><span>{application.createdBy}</span><span>{formatDate(application.updatedAt, i18n.locale)}</span></Button>) : <NonIdealState icon="key" title={i18n.t("developerConsole.noOauthClients")} description={query ? i18n.t("developerConsole.adjustSearch") : i18n.t("developerConsole.oauthClientsLegacyDescription")} />}
      </div>
      <Dialog isOpen={dialogOpen} onClose={() => !creating && setDialogOpen(false)} title={i18n.t("developerConsole.newOauthClient")}>
        <DialogBody>
          {error ? <p className="developer-console-oauth-clients__error" role="alert">{error}</p> : null}
          <FormGroup label={i18n.t("developerConsole.client.name")}><InputGroup autoFocus onChange={(event) => setDisplayName(event.currentTarget.value)} value={displayName} /></FormGroup>
          <FormGroup label={i18n.t("developerConsole.project")}><HTMLSelect fill onChange={(event) => setProjectId(event.currentTarget.value)} options={projects.map((project) => ({label: project.name, value: project.projectId}))} value={projectId} /></FormGroup>
          <FormGroup helperText={i18n.t("developerConsole.redirectUrlsHelp")} label={i18n.t("developerConsole.redirectUrls")}><InputGroup onChange={(event) => setRedirectUri(event.currentTarget.value)} placeholder="https://app.example.com/auth/callback" value={redirectUri} /></FormGroup>
        </DialogBody>
        <DialogFooter actions={<><Button disabled={creating} onClick={() => setDialogOpen(false)} text={i18n.t("common.cancel")} /><Button disabled={!displayName.trim() || !projectId || !hasValidRedirectUri([redirectUri])} intent="primary" loading={creating} onClick={() => void createOauthClient()} text={i18n.t("developerConsole.create")} /></>} />
      </Dialog>
    </section>
  );
}
