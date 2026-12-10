import {Button, Callout, Checkbox, DialogBody, FormGroup, HTMLSelect, Icon, InputGroup, Spinner, Tag} from "@blueprintjs/core";
import {useRef} from "react";
import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {LocalizedDialog} from "../../../components/LocalizedDialog";
import {useI18n} from "../../../i18n/context";
import {freeApplicationShareCopy} from "./freeApplicationShareCopy";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import "./FreeApplicationShareDialog.css";

export type FreeApplicationShareLink = {shareId: string; title: string; expiresAt: string; revokedAt?: string};
export interface FreeApplicationShareDialogProps {
  launch: PlatformApplicationLaunchResponse; open: boolean; links: FreeApplicationShareLink[];
  url: string; error: string; copied: boolean; busy: string | null; listFailed: boolean;
  days: number; consent: boolean; onDaysChange: (days: number) => void; onConsentChange: (consent: boolean) => void;
  onCreate: () => void; onCopy: () => void; onRevoke: (id: string) => void; onRetry: () => void; onClose: () => void;
}

/** Blueprint owns modal, keyboard/focus handling, controls and feedback;
 * the shared standalone/project host owns link authority and requests. */
export function FreeApplicationShareDialog(props: FreeApplicationShareDialogProps) {
  const i18n = useI18n(), copy = freeApplicationShareCopy(i18n.locale), linkInput = useRef<HTMLInputElement>(null);
  const busy = props.busy !== null, loading = props.busy === "load";
  const visibleLinks = props.links.filter(link => !link.revokedAt);
  const activeCount = visibleLinks.filter(link => Date.parse(link.expiresAt) > Date.now()).length;
  const date = (value: string) => Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat(i18n.locale, {dateStyle: "medium", timeStyle: "short"}).format(new Date(value)) : "—";
  return <LocalizedDialog isOpen={props.open} onClose={props.onClose} title={copy.share} icon="share"
    className="free-app-share-dialog" usePortal={false} aria-label={copy.share}>
    <DialogBody className="free-app-share-dialog__body">
      <div className="free-app-share-dialog__application">
        <div className="free-app-share-dialog__app-icon"><Icon icon="application" size={22}/></div>
        <div className="free-app-share-dialog__application-name"><strong>{props.launch.application.title}</strong></div>
      </div>
      <p className="free-app-share-dialog__access"><Icon icon="globe" size={14}/><span>{copy.publicDescription}</span></p>
      <div className="free-app-share-dialog__settings">
        <FormGroup label={copy.expiry} labelFor="free-app-share-expiry">
          <HTMLSelect id="free-app-share-expiry" value={props.days} disabled={busy} onChange={e => props.onDaysChange(Number(e.target.value))}
            options={[1, 7, 30].map(days => ({value: days, label: `${days} ${days === 1 && i18n.locale.startsWith("en") ? "day" : copy.days}`}))}/>
        </FormGroup>
        <Checkbox checked={props.consent} disabled={busy} onChange={e => props.onConsentChange(e.currentTarget.checked)} label={copy.consent}/>
        <Button intent="primary" icon="link" disabled={!props.consent || busy} loading={props.busy === "create"} onClick={props.onCreate} text={props.busy === "create" ? copy.creating : copy.create}/>
      </div>
      {props.url ? <section className="free-app-share-dialog__created" aria-label={copy.generated}>
        <div className="free-app-share-dialog__created-title"><Icon icon="tick-circle" intent="success"/><strong>{copy.generated}</strong></div>
        <FormGroup label={copy.link} labelFor="free-app-share-url" helperText={copy.linkHint}>
          <div className="free-app-share-dialog__copy-row">
            <InputGroup id="free-app-share-url" aria-label={copy.link} inputRef={linkInput} leftIcon="link" value={props.url} readOnly onFocus={e => e.target.select()}/>
            <Button icon={props.copied ? "tick" : "duplicate"} intent={props.copied ? "success" : "primary"} outlined onClick={() => {linkInput.current?.focus(); linkInput.current?.select(); props.onCopy();}} text={props.copied ? copy.copied : copy.copy}/>
          </div>
        </FormGroup>
        <span className="free-app-share-dialog__sr" role="status">{props.copied ? copy.copied : ""}</span>
      </section> : null}
      {props.error ? <Callout intent="danger" icon="error" role="alert">{props.error}</Callout> : null}
      <section className="free-app-share-dialog__links" aria-label={copy.links} aria-busy={loading}>
        <header><h3>{copy.links}</h3><Tag minimal round>{activeCount}</Tag></header>
        {loading ? <div className="free-app-share-dialog__loading" role="status"><Spinner size={20}/><span>{copy.loading}</span></div>
          : props.listFailed ? <Button icon="refresh" outlined onClick={props.onRetry} text={copy.retry}/>
          : visibleLinks.length === 0 ? <p className="free-app-share-dialog__empty">{copy.empty}</p>
          : <ul>{visibleLinks.map(link => {
            const expired = Date.parse(link.expiresAt) <= Date.now(), disabled = Boolean(link.revokedAt) || expired;
            return <li key={link.shareId}>
              <Icon icon="link" className="free-app-share-dialog__link-icon"/>
              <div className="free-app-share-dialog__link-info"><strong title={link.title}>{link.title}</strong><span>{copy.expires} · {date(link.expiresAt)}</span></div>
              {expired ? <Tag minimal>{copy.expired}</Tag> : null}
              {!disabled ? <Button minimal intent="danger" icon="disable" disabled={busy} loading={props.busy === `revoke:${link.shareId}`}
                onClick={() => props.onRevoke(link.shareId)} text={props.busy === `revoke:${link.shareId}` ? copy.revoking : copy.revoke}/> : null}
            </li>;
          })}</ul>}
      </section>
      <details className="free-app-share-dialog__access-details"><summary>{copy.accessDetails}</summary><p>{copy.expiryHint}</p></details>
    </DialogBody>
  </LocalizedDialog>;
}
