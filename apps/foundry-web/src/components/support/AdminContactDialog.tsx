import { Button, Callout, FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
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

interface AdminContactDialogProps {
  account?: AdminContactAccount | null;
  open: boolean;
  source: string;
  onOpenChange: (open: boolean) => void;
}

const CONTACT_REASONS: PlatformAdminContactReason[] = [
  "access",
  "password",
  "registration",
  "technical",
  "other"
];

export function AdminContactDialog({
  account,
  open,
  source,
  onOpenChange
}: AdminContactDialogProps) {
  const i18n = useI18n();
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

  return (
    <div className="admin-contact-overlay" role="presentation">
      <section
        aria-labelledby="admin-contact-title"
        aria-modal="true"
        className="admin-contact-dialog"
        role="dialog"
      >
        <header className="admin-contact-dialog__header">
          <div>
            <p>{i18n.t("adminContact.kicker")}</p>
            <h2 id="admin-contact-title">{i18n.t("adminContact.title")}</h2>
          </div>
          <Button
            aria-label={i18n.t("common.close")}
            icon="cross"
            minimal
            onClick={() => onOpenChange(false)}
          />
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
            if (canSubmit) void submitContactRequest();
          }}
        >
          <div className="admin-contact-form__row">
            <FormGroup label={i18n.t("adminContact.name")} labelFor="admin-contact-name">
              <InputGroup
                id="admin-contact-name"
                autoComplete="name"
                placeholder={i18n.t("adminContact.namePlaceholder")}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("adminContact.contact")} labelFor="admin-contact-contact">
              <InputGroup
                id="admin-contact-contact"
                autoComplete="email"
                placeholder={i18n.t("adminContact.contactPlaceholder")}
                value={contact}
                onChange={(event) => setContact(event.currentTarget.value)}
              />
            </FormGroup>
          </div>

          <div className="admin-contact-form__row">
            <FormGroup label={i18n.t("adminContact.reason")} labelFor="admin-contact-reason">
              <HTMLSelect
                fill
                id="admin-contact-reason"
                value={reason}
                onChange={(event) => setReason(event.currentTarget.value as PlatformAdminContactReason)}
              >
                {CONTACT_REASONS.map((item) => (
                  <option key={item} value={item}>{adminContactReasonLabel(item)}</option>
                ))}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("adminContact.subject")} labelFor="admin-contact-subject">
              <InputGroup
                id="admin-contact-subject"
                placeholder={i18n.t("adminContact.subjectPlaceholder")}
                value={subject}
                onChange={(event) => setSubject(event.currentTarget.value)}
              />
            </FormGroup>
          </div>

          <FormGroup label={i18n.t("adminContact.message")} labelFor="admin-contact-message">
            <textarea
              id="admin-contact-message"
              className="admin-contact-form__message"
              maxLength={4000}
              placeholder={i18n.t("adminContact.messagePlaceholder")}
              value={message}
              onChange={(event) => setMessage(event.currentTarget.value)}
            />
          </FormGroup>

          <footer className="admin-contact-dialog__footer">
            <Button type="button" onClick={() => onOpenChange(false)}>
              {i18n.t("common.cancel")}
            </Button>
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
    </div>
  );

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
