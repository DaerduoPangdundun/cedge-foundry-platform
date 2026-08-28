import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { accountEffectiveAccess, isAuthManager } from "./accountSettingsModel";
import type { AccountSettingsView } from "./accountSettingsTypes";
import { useAccountSecurityController } from "./useAccountSecurityController";
import { useAccountSessionsController } from "./useAccountSessionsController";

export function useAccountSettingsController({
  open,
  session,
  onSessionRefresh
}: {
  open: boolean;
  session: PlatformAuthSessionResponse | null;
  onSessionRefresh: (session: PlatformAuthSessionResponse) => void;
}) {
  const i18n = useI18n();
  const [view, setView] = useState<AccountSettingsView>("profile");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView("profile");
    setMessage(null);
    setError(null);
  }, [open]);

  const security = useAccountSecurityController({
    i18n,
    onSessionRefresh,
    open,
    setError,
    setMessage
  });
  const sessions = useAccountSessionsController({
    enabled: open && view === "sessions",
    i18n,
    onSessionRefresh,
    setError,
    setMessage
  });

  return {
    effectiveAccess: accountEffectiveAccess(session),
    error,
    manager: isAuthManager(session),
    message,
    security,
    sessions,
    setView,
    user: session?.user,
    view
  };
}

export type AccountSettingsController = ReturnType<typeof useAccountSettingsController>;
