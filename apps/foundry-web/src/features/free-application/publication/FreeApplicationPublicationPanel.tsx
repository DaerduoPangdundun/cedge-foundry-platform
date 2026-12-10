import { Button, FormGroup, Icon, InputGroup, TextArea } from "@blueprintjs/core";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { useState } from "react";
import type { PlatformFreeApplicationPublication, PlatformFreeApplicationPublishRequest } from "#shared/applications";
import { useI18n } from "../../../i18n/context";
import type { ThemeMode } from "../../../shared/types";
import { CodeMonacoSurface } from "../../code-repositories/ide/editor/CodeMonacoSurface";
import { freeApplicationEditorFile } from "../editor/freeApplicationEditorModel";

export function FreeApplicationPublicationPanel({ draft, bridgeText, publication, busy, repoId, theme, onDraftChange, onBridgeChange, onClose }: {
  draft: PlatformFreeApplicationPublishRequest; bridgeText: string; publication: PlatformFreeApplicationPublication | null;
  busy: boolean; repoId: string; theme: ThemeMode;
  onDraftChange: (value: PlatformFreeApplicationPublishRequest) => void; onBridgeChange: (value: string) => void; onClose: () => void;
}) {
  const i18n = useI18n();
  const [showCapabilities, setShowCapabilities] = useState(false);
  return <aside className="free-application-publication code-side-panel" aria-label={i18n.t("freeApplication.publicationSettings")}>
    <header><Icon icon="settings" /><strong>{i18n.t("freeApplication.publicationSettings")}</strong>
      <Button small minimal icon="cross" aria-label={i18n.t("freeApplication.close")} onClick={onClose} /></header>
    <div className="free-application-publication__fields">
      {([['title', 'freeApplication.title'], ['slug', 'freeApplication.slug'], ['entryPoint', 'freeApplication.entryPoint']] as const).map(([field, key]) =>
        <FormGroup key={field} label={i18n.t(key)} labelFor={`free-application-${field}`}>
          <InputGroup id={`free-application-${field}`} disabled={busy} value={draft[field] ?? ""}
            onChange={event => onDraftChange({ ...draft, [field]: event.currentTarget.value })} />
        </FormGroup>)}
      <FormGroup label={i18n.t("freeApplication.description")} labelFor="free-application-description">
        <TextArea id="free-application-description" fill rows={3} disabled={busy} value={draft.description}
          onChange={event => onDraftChange({ ...draft, description: event.currentTarget.value })} />
      </FormGroup>
      <p className="free-application-publication__help">{i18n.t("freeApplication.publishHelp")}</p>
      {publication ? <p className="free-application-publication__version"><Icon icon="tick-circle" />{i18n.t("freeApplication.publishedVersion", { version: publication.version })}</p> : null}
      <Button fill alignText="left" minimal icon="key" rightIcon={showCapabilities ? "chevron-up" : "chevron-down"}
        aria-expanded={showCapabilities} onClick={() => setShowCapabilities(value => !value)}>{i18n.t("freeApplication.capabilities")}</Button>
      {showCapabilities ? <><p className="free-application-publication__help">{i18n.t("freeApplication.capabilitiesHelp")}</p>
        <div className="free-application-publication__capabilities" aria-label={i18n.t("freeApplication.capabilities")}>
          <CodeMonacoSurface activeFile={freeApplicationEditorFile({ path: "application.bridge.json", content: bridgeText }, `${repoId}/settings`, "")}
            editorContent={bridgeText} i18n={i18n} repoId={`${repoId}/settings`} theme={theme} readOnly={busy}
            onEditorChange={value => { if (!busy) onBridgeChange(value); }} onMount={editor => editor.updateOptions({ readOnly: busy, glyphMargin: false, minimap: { enabled: false } })} />
        </div></> : null}
    </div>
  </aside>;
}
