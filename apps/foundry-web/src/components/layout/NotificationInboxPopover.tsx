import type { ActionNotificationInboxRecord, ActionNotificationInboxResponse } from "#shared/actions";
import { Icon, Spinner } from "@blueprintjs/core";
import { useEffect, useState, type CSSProperties } from "react";
import { useI18n } from "../../i18n/context";
import { apiGet } from "../../shared/api";

type NotificationInboxPopoverProps = {
  open: boolean;
  projectId?: string;
  onClose: () => void;
  position: { left: number; top: number; width: number };
};

type NotificationState = {
  error: string | null;
  loading: boolean;
  loadingMore: boolean;
  notifications: ActionNotificationInboxRecord[];
  nextCursor: string | null;
};

export function NotificationInboxPopover({
  open,
  projectId,
  onClose,
  position
}: NotificationInboxPopoverProps) {
  const i18n = useI18n();
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<NotificationState>({
    error: null,
    loading: false,
    loadingMore: false,
    notifications: [],
    nextCursor: null
  });

  useEffect(() => {
    if (!open) return undefined;
    const normalizedProjectId = projectId?.trim();
    if (!normalizedProjectId) {
      setState({ error: null, loading: false, loadingMore: false, notifications: [], nextCursor: null });
      return undefined;
    }

    const controller = new AbortController();
    setState({ error: null, loading: true, loadingMore: false, notifications: [], nextCursor: null });
    void apiGet<ActionNotificationInboxResponse>(
      `/api/proposals/notifications?projectId=${encodeURIComponent(normalizedProjectId)}&limit=20`,
      { signal: controller.signal, retry: { maxAttempts: 2, maxDelayMs: 2_000 } }
    ).then((response) => {
      if (!controller.signal.aborted) {
        setState({
          error: null,
          loading: false,
          loadingMore: false,
          notifications: response.notifications,
          nextCursor: response.page?.nextCursor ?? null
        });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState({
          error: error instanceof Error ? error.message : i18n.t("notifications.error"),
          loading: false,
          loadingMore: false,
          notifications: [],
          nextCursor: null
        });
      }
    });
    return () => controller.abort();
  }, [i18n, open, projectId, reloadToken]);

  const loadMore = () => {
    const normalizedProjectId = projectId?.trim();
    const cursor = state.nextCursor;
    if (!normalizedProjectId || !cursor || state.loading || state.loadingMore) return;
    setState((current) => ({ ...current, error: null, loadingMore: true }));
    void apiGet<ActionNotificationInboxResponse>(
      `/api/proposals/notifications?projectId=${encodeURIComponent(normalizedProjectId)}&limit=20&cursor=${encodeURIComponent(cursor)}`,
      { retry: { maxAttempts: 2, maxDelayMs: 2_000 } }
    ).then((response) => {
      setState((current) => {
        const existing = new Set(current.notifications.map((notification) => notification.notificationId));
        return {
          error: null,
          loading: false,
          loadingMore: false,
          notifications: [
            ...current.notifications,
            ...response.notifications.filter((notification) => !existing.has(notification.notificationId))
          ],
          nextCursor: response.page?.nextCursor ?? null
        };
      });
    }).catch((error: unknown) => {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : i18n.t("notifications.error"),
        loadingMore: false
      }));
    });
  };

  if (!open) return null;

  return (
    <section
      aria-label={i18n.t("notifications.aria")}
      className="product-top-bar__notification-popover"
      role="dialog"
      style={position as CSSProperties}
    >
      <header className="product-top-bar__notification-header">
        <div>
          <strong>{i18n.t("primary.notifications")}</strong>
          <small>{i18n.t("notifications.internal")}</small>
        </div>
        <div className="product-top-bar__notification-header-actions">
          <button
            aria-label={i18n.t("notifications.refresh")}
            className="product-top-bar__notification-icon-button"
            disabled={state.loading}
            onClick={() => setReloadToken((current) => current + 1)}
            title={i18n.t("notifications.refresh")}
            type="button"
          >
            <Icon icon="refresh" />
          </button>
          <button
            aria-label={i18n.t("common.close")}
            className="product-top-bar__notification-icon-button"
            onClick={onClose}
            title={i18n.t("common.close")}
            type="button"
          >
            <Icon icon="cross" />
          </button>
        </div>
      </header>
      <div aria-live="polite" className="product-top-bar__notification-body">
        {state.loading ? (
          <div className="product-top-bar__notification-state">
            <Spinner size={20} />
            <span>{i18n.t("notifications.loading")}</span>
          </div>
        ) : state.error ? (
          <div className="product-top-bar__notification-state is-error">
            <span>{i18n.t("notifications.error")}</span>
            <button
              className="product-top-bar__notification-retry"
              onClick={() => setReloadToken((current) => current + 1)}
              type="button"
            >
              {i18n.t("notifications.refresh")}
            </button>
          </div>
        ) : state.notifications.length ? (
          <>
            <ol className="product-top-bar__notification-list">
              {state.notifications.map((notification) => (
                <li key={notification.notificationId}>
                  <article className="product-top-bar__notification-item">
                    <div className="product-top-bar__notification-item-heading">
                      <strong>{notification.subject}</strong>
                      <time dateTime={notification.deliveredAt}>
                        {i18n.dateTime(notification.deliveredAt, { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                    </div>
                    <p>{notification.body}</p>
                    {notification.link ? (
                      <a className="product-top-bar__notification-link" href={notification.link} onClick={onClose}>
                        {notification.linkLabel || i18n.t("notifications.open")}
                        <Icon icon="arrow-right" />
                      </a>
                    ) : null}
                  </article>
                </li>
              ))}
            </ol>
            {state.nextCursor ? (
              <div className="product-top-bar__notification-pagination">
                <button
                  className="product-top-bar__notification-retry"
                  disabled={state.loadingMore}
                  onClick={loadMore}
                  type="button"
                >
                  {state.loadingMore ? i18n.t("notifications.loading") : i18n.t("notifications.loadMore")}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="product-top-bar__notification-state">
            <Icon icon="notifications" />
            <span>{i18n.t("notifications.empty")}</span>
          </div>
        )}
      </div>
      {projectId?.trim() ? (
        <footer className="product-top-bar__notification-footer">
          {i18n.t("notifications.scope")}: {projectId.trim()}
        </footer>
      ) : null}
    </section>
  );
}
