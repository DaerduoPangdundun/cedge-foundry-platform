import { Spinner } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

export function DeveloperApplicationDocumentationLoading() {
  const i18n = useI18n();
  return (
    <section className="developer-console-documentation-loading" aria-label={i18n.t("developerConsole.startDeveloping.loadingDocumentation")} role="status">
      <Spinner size={48} />
      <strong>{i18n.t("developerConsole.startDeveloping.loadingDocumentation")}</strong>
    </section>
  );
}


export function DeveloperApplicationGuideLoading({ title }: { title?: string }) {
  const i18n = useI18n();
  return (
    <section className="developer-console-guide-loading" aria-label={i18n.t("developerConsole.guides.loading")} role="status">
      {title ? <h1>{title}</h1> : null}
      <span><Spinner size={48} /><strong>{i18n.t("developerConsole.guides.loading")}</strong></span>
    </section>
  );
}
