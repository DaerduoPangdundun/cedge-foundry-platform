import React, { type ErrorInfo, type ReactNode } from "react";
import { detectLocale, type Locale, type MessageKey } from "../i18n/core";
import { createInitialI18n } from "../i18n/loader";

interface AppErrorBoundaryState {
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

type ErrorBoundaryCopy = {
  description: string;
  eyebrow: string;
  reload: string;
  title: string;
  tryAgain: string;
};

const errorBoundaryKeys = {
  description: "app.errorBoundary.description",
  eyebrow: "app.errorBoundary.eyebrow",
  reload: "app.errorBoundary.reload",
  title: "app.errorBoundary.title",
  tryAgain: "app.errorBoundary.tryAgain"
} as const satisfies Record<keyof ErrorBoundaryCopy, MessageKey>;

export function getErrorBoundaryCopy(locale: Locale): ErrorBoundaryCopy {
  const i18n = createInitialI18n(locale);

  return {
    description: i18n.t(errorBoundaryKeys.description),
    eyebrow: i18n.t(errorBoundaryKeys.eyebrow),
    reload: i18n.t(errorBoundaryKeys.reload),
    title: i18n.t(errorBoundaryKeys.title),
    tryAgain: i18n.t(errorBoundaryKeys.tryAgain)
  };
}

export class AppErrorBoundary extends React.Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    error: null,
    errorInfo: null
  };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({ errorInfo });
    console.error("Foundry frontend render error", error, errorInfo);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const copy = getErrorBoundaryCopy(detectLocale());

    return (
      <main className="app-error-boundary" role="alert">
        <section className="app-error-boundary__panel">
          <p className="app-error-boundary__eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
          <div className="app-error-boundary__actions">
            <button type="button" onClick={() => this.setState({ error: null, errorInfo: null })}>
              {copy.tryAgain}
            </button>
            <button type="button" onClick={() => window.location.reload()}>
              {copy.reload}
            </button>
          </div>
          <pre>{this.state.error.message}</pre>
          {this.state.errorInfo?.componentStack ? <pre>{this.state.errorInfo.componentStack}</pre> : null}
        </section>
      </main>
    );
  }
}
