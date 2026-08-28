import { Icon, Spinner, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeTreeItem } from "../../../../shared/types";
import { codeNodeIcon, formatBytes } from "../../domain/codeUtils";

export function CodeWorkspaceSearchPanel({
  i18n,
  query,
  results,
  searching,
  truncated,
  onOpenFile,
  onQueryChange
}: {
  i18n: I18nApi;
  query: string;
  results: FoundryCodeTreeItem[];
  searching: boolean;
  truncated: boolean;
  onOpenFile: (path: string) => void;
  onQueryChange: (value: string) => void;
}) {
  return (
    <aside className="code-side-panel">
      <header>
        <h2>{i18n.t("code.libraries.search")}</h2>
      </header>
      <label className="code-file-search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("code.libraries.search")}
          placeholder={i18n.t("code.explorer.newFilePath")}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
        {searching ? <Spinner size={12} /> : null}
      </label>
      <div className="code-search-results">
        {results.map((file) => (
          <button key={file.path} onClick={() => onOpenFile(file.path)} type="button">
            <Icon icon={codeNodeIcon(file) as never} />
            <span>{file.path}</span>
            <small>{formatBytes(file.size)}</small>
          </button>
        ))}
        {!searching && query.trim().length >= 2 && !results.length ? <small>{i18n.t("code.libraries.noResults")}</small> : null}
        {truncated ? <Tag minimal intent="warning">{i18n.t("code.libraries.moreResults")}</Tag> : null}
      </div>
    </aside>
  );
}
