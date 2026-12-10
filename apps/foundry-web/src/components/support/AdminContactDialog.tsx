import { Button, Callout, FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useEffect, useId, useMemo, useState } from "react";
import { useI18n } from "../../i18n/context";
import { apiPost } from "../../shared/api";
import type {
  PlatformAdminContactReason,
  PlatformAdminContactResponse
} from "../../shared/types";
import "../../styles/vendor/blueprint-deferred-forms.scss";

export interface AdminContactAccount {
  displayName?: string;
  email?: string;
  username?: string;
}

interface AdminContactFormProps {
  account?: AdminContactAccount | null;
  source: string;
}

interface AdminContactDialogProps extends AdminContactFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CONTACT_REASONS: PlatformAdminContactReason[] = [
  "access",
  "password",
  "registration",
  "technical",
  "other"
];

export function AdminContactDialog({ onOpenChange, ...props }: AdminContactDialogProps) {
  return <AdminContactForm {...props} onClose={() => onOpenChange(false)} />;
}

export function AdminContactForm({
  account,
  open = true,
  source,
  onClose
}: AdminContactFormProps & { open?: boolean; onClose?: () => void }) {
  const i18n = useI18n();
  const id = useId();
  const defaultName = account?.displayName ?? "";
  const defaultContact = account?.email ?? account?.username ?? "";
  const [name, setName] = useState(defaultName);
  const [contact, setContact] = useState(defaultContact);
  const [reason, setReason] = useState<PlatformAdminContactReason>("access");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<PlatformAdminContactResponse | null>(null);
  const canSubmit = contact.trim().length > 0 && message.trim().length > 0;

  const pageUrl = useMemo(() => {
    if (typeof window === "undefined") return undefined;
    return window.location.href;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setName((current) => current || defaultName);
    setContact((current) => current || defaultContact);
    setError(null);
  }, [defaultContact, defaultName, open]);

  if (!open) return null;

  async function submitContactRequest() {
    setSubmitting(true);
    setError(null);
    try {
      const result = await apiPost<PlatformAdminContactResponse>("/api/support/admin-contact", {
        contact: contact.trim(),
        message: message.trim(),
        name: name.trim() || undefined,
        pageUrl,
        reason,
        source,
        subject: subject.trim() || undefined
      });
      setResponse(result);
      setMessage("");
      setSubject("");
    } catch (err) {
      setError(err instanceof Error ? err.message : i18n.t("adminContact.error"));
    } finally {
      setSubmitting(false);
    }
  }

  const content = (
    <section
      aria-labelledby={`${id}-title`}
      aria-modal={onClose ? true : undefined}
      className={onClose ? "admin-contact-dialog" : "admin-contact-panel"}
      role={onClose ? "dialog" : undefined}
    >
      <header className="admin-contact-dialog__header">
        <div>
          {onClose && <p>{i18n.t("adminContact.kicker")}</p>}
          <h2 id={`${id}-title`}>{i18n.t("adminContact.title")}</h2>
        </div>
        {onClose && <Button
          aria-label={i18n.t("common.close")}
          icon="cross"
          minimal
          onClick={onClose}
        />}
      </header>

      <p className="admin-contact-dialog__copy">{i18n.t("adminContact.body")}</p>

      {response ? (
        <Callout className="admin-contact-dialog__notice" intent="success" icon="tick">
          {i18n.t("adminContact.success", { requestId: response.requestId })}
        </Callout>
      ) : null}
      {error ? (
        <Callout className="admin-contact-dialog__notice" intent="danger" icon="error">
          {error}
        </Callout>
      ) : null}

      <form
        className="admin-contact-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && !submitting) void submitContactRequest();
        }}
      >
        <div className="admin-contact-form__row">
          <FormGroup label={i18n.t("adminContact.name")} labelFor={`${id}-name`}>
            <InputGroup
              id={`${id}-name`}
              autoComplete="name"
              placeholder={i18n.t("adminContact.namePlaceholder")}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("adminContact.contact")} labelFor={`${id}-contact`}>
            <InputGroup
              id={`${id}-contact`}
              autoComplete="email"
              placeholder={i18n.t("adminContact.contactPlaceholder")}
              value={contact}
              onChange={(event) => setContact(event.currentTarget.value)}
            />
          </FormGroup>
        </div>

        <div className="admin-contact-form__row">
          <FormGroup label={i18n.t("adminContact.reason")} labelFor={`${id}-reason`}>
            <HTMLSelect
              fill
              id={`${id}-reason`}
              value={reason}
              onChange={(event) => setReason(event.currentTarget.value as PlatformAdminContactReason)}
            >
              {CONTACT_REASONS.map((item) => (
                <option key={item} value={item}>{adminContactReasonLabel(item)}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("adminContact.subject")} labelFor={`${id}-subject`}>
            <InputGroup
              id={`${id}-subject`}
              placeholder={i18n.t("adminContact.subjectPlaceholder")}
              value={subject}
              onChange={(event) => setSubject(event.currentTarget.value)}
            />
          </FormGroup>
        </div>

        <FormGroup label={i18n.t("adminContact.message")} labelFor={`${id}-message`}>
          <textarea
            id={`${id}-message`}
            className="admin-contact-form__message"
            maxLength={4000}
            placeholder={i18n.t("adminContact.messagePlaceholder")}
            value={message}
            onChange={(event) => setMessage(event.currentTarget.value)}
          />
        </FormGroup>

        <footer className="admin-contact-dialog__footer">
          {onClose && <Button type="button" onClick={onClose}>
            {i18n.t("common.cancel")}
          </Button>}
          <Button
            disabled={!canSubmit}
            intent="primary"
            loading={submitting}
            type="submit"
          >
            {i18n.t("adminContact.submit")}
          </Button>
        </footer>
      </form>
    </section>
  );
  return onClose ? <div className="admin-contact-overlay" role="presentation">{content}</div> : content;

  function adminContactReasonLabel(value: PlatformAdminContactReason): string {
    switch (value) {
      case "access":
        return i18n.t("adminContact.reason.access");
      case "password":
        return i18n.t("adminContact.reason.password");
      case "registration":
        return i18n.t("adminContact.reason.registration");
      case "technical":
        return i18n.t("adminContact.reason.technical");
      case "other":
        return i18n.t("adminContact.reason.other");
    }
  }
}
