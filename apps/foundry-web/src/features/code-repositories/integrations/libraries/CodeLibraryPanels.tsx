import { Button, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { CodeLibraryPackage } from "../../domain/codeTypes";

export function CodeLibrariesPanel({
  i18n,
  libraries,
  query,
  selectedLibraryId,
  onQueryChange,
  onSelectLibrary
}: {
  i18n: I18nApi;
  libraries: CodeLibraryPackage[];
  query: string;
  selectedLibraryId: string | null;
  onQueryChange: (value: string) => void;
  onSelectLibrary: (id: string) => void;
}) {
  const normalizedQuery = query.trim().toLowerCase();
  const visiblePackages = libraries.filter((library) => {
    if (!normalizedQuery) return true;
    return `${library.id} ${library.name} ${i18n.t(library.descriptionKey)}`.toLowerCase().includes(normalizedQuery);
  });
  const installed = visiblePackages.filter((library) => library.installed);
  const available = visiblePackages.filter((library) => !library.installed);

  return (
    <aside className="code-side-panel code-libraries-panel">
      <header>
        <h2>{i18n.t("code.libraries.title")}</h2>
      </header>
      <label className="code-file-search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("code.libraries.search")}
          placeholder={i18n.t("code.libraries.searchPlaceholder")}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
      </label>
      <section>
        <strong>{i18n.t(normalizedQuery ? "code.libraries.searchResults" : "code.libraries.installed")}</strong>
        {(normalizedQuery ? visiblePackages : installed).map((library) => (
          <button
            className={selectedLibraryId === library.id ? "code-library-row active" : "code-library-row"}
            key={library.id}
            onClick={() => onSelectLibrary(library.id)}
            type="button"
          >
            <span>
              <Icon className={library.installed ? "code-library-row__installed-icon" : undefined} icon={library.installed ? "tick-circle" : "cube"} />
              <span>
                <strong>{library.name}</strong>
                <small>{i18n.t(library.descriptionKey)}</small>
              </span>
            </span>
            {library.installed ? <Tag minimal intent="success">{i18n.t("code.libraries.installedStatus")}</Tag> : <Button minimal small>{i18n.t("code.libraries.add")}</Button>}
          </button>
        ))}
        {!visiblePackages.length ? <small>{i18n.t("code.libraries.noResults")}</small> : null}
      </section>
      {!normalizedQuery && available.length ? (
        <section>
          <strong>{i18n.t("code.libraries.available")}</strong>
          {available.map((library) => (
            <button
              className={selectedLibraryId === library.id ? "code-library-row active" : "code-library-row"}
              key={library.id}
              onClick={() => onSelectLibrary(library.id)}
              type="button"
            >
              <span>
                <Icon icon="cube-add" />
                <span>
                  <strong>{library.name}</strong>
                  <small>{i18n.t(library.descriptionKey)}</small>
                </span>
              </span>
              <Button minimal small>{i18n.t("code.libraries.add")}</Button>
            </button>
          ))}
        </section>
      ) : null}
    </aside>
  );
}

export function CodeLibraryDetail({
  i18n,
  installing,
  library,
  taskStatus,
  onInstall
}: {
  i18n: I18nApi;
  installing: boolean;
  library: CodeLibraryPackage;
  taskStatus: "installing" | "complete" | null;
  onInstall: () => void;
}) {
  return (
    <section className="code-library-detail">
      <header>
        <div>
          <Icon icon="cube" />
          <span>
            <h2>{library.name}</h2>
            <small>{i18n.t("code.libraries.externalSystemCategory")}</small>
          </span>
        </div>
        <Button disabled={library.installed} intent={library.installed ? "success" : "primary"} loading={installing} onClick={onInstall}>
          {i18n.t(library.installed ? "code.libraries.installedStatus" : "code.libraries.installLibrary")}
        </Button>
      </header>
      <div className="code-library-detail__content">
        <section>
          <h3>{i18n.t("code.libraries.description")}</h3>
          <p>{i18n.t(library.descriptionKey)}</p>
        </section>
        <section>
          <h3>{i18n.t("code.libraries.pythonInformation")}</h3>
          <dl>
            <dt>{i18n.t("code.libraries.libraryName")}</dt>
            <dd>{library.name}</dd>
            <dt>{i18n.t("code.libraries.latestVersion")}</dt>
            <dd>0.8.24</dd>
            <dt>{i18n.t("code.libraries.license")}</dt>
            <dd>OSS</dd>
          </dl>
        </section>
      </div>
      {taskStatus ? (
        <footer className="code-task-runner-dock">
          <strong>{i18n.t("code.libraries.taskRunner")}</strong>
          <div>
            <span>{i18n.t("code.libraries.installingPackage", { name: library.name })}</span>
            <span>{`pip install ${library.name}`}</span>
            <span>{i18n.t("code.libraries.resolvingDependencies")}</span>
            {taskStatus === "complete" ? <span>{i18n.t("code.libraries.installComplete", { name: library.name })}</span> : null}
          </div>
        </footer>
      ) : null}
    </section>
  );
}
