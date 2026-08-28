import { Button, Callout, type Intent } from "@blueprintjs/core";
import { useEffect } from "react";

export function MachineryNotice({
  autoDismissMs,
  closeLabel,
  intent = "primary",
  message,
  onDismiss,
}: {
  autoDismissMs?: number;
  closeLabel: string;
  intent?: Intent;
  message: string;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!autoDismissMs) return undefined;
    const timeout = window.setTimeout(onDismiss, autoDismissMs);
    return () => window.clearTimeout(timeout);
  }, [autoDismissMs, message, onDismiss]);

  return (
    <Callout
      aria-live="polite"
      className="machinery-notice"
      intent={intent}
      role="status"
    >
      <span className="machinery-notice-copy">{message}</span>
      <Button
        aria-label={closeLabel}
        className="machinery-notice-close"
        icon="cross"
        minimal
        onClick={onDismiss}
        small
        title={closeLabel}
      />
    </Callout>
  );
}
