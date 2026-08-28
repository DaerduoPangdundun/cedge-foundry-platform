import { Button, Icon, Popover } from "@blueprintjs/core";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";

export function ObjectExplorerSearchHelp({ copy }: { copy: ObjectExplorerCopy }) {
  return (
    <Popover
      content={
        <section className="object-explorer-search-help">
          <header>
            <Icon icon="search" />
            <div>
              <h2>{copy.searchSyntax}</h2>
              <p>{copy.searchSyntaxDescription}</p>
            </div>
          </header>
          <dl>
            <SyntaxRow label={copy.searchPhrase} example={'"yellow cab"'} />
            <SyntaxRow label={copy.searchBoolean} example="Manhattan AND (yellow OR green) NOT Brooklyn" />
            <SyntaxRow label={copy.searchWildcard} example="bro* · qu?ck" />
            <SyntaxRow label={copy.searchFuzzy} example="quikc~" />
          </dl>
          <p className="object-explorer-search-help-note">{copy.searchAnalyzerNote}</p>
          <p className="object-explorer-search-help-warning">
            <Icon icon="warning-sign" />
            <span>{copy.searchLeadingWildcardWarning}</span>
          </p>
        </section>
      }
      placement="bottom-end"
    >
      <Button aria-label={copy.searchHelp} icon="help" minimal title={copy.searchHelp} />
    </Popover>
  );
}

function SyntaxRow({ example, label }: { example: string; label: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd><code>{example}</code></dd>
    </div>
  );
}
